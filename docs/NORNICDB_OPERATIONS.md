# NornicDB Operations

Synesis runs NornicDB as the RAG graph/vector database. The default deployment
is a single `synesis-nornicdb` pod with a durable PVC and Bolt service on
`7687`.

## Planner Fanout

Planner retrieval uses two coordinated NornicDB surfaces:

- native HTTPS search for BM25 and, with a configured query embedder, vector
  retrieval, reciprocal rank fusion, and optional cross-encoder reranking;
- parameterized Bolt queries for principal-derived scope/ACL/temporal checks and
  bounded graph expansion around the returned candidate IDs.

If native HTTP search is temporarily unavailable, the planner degrades to the
Bolt vector procedure. NornicDB scores remain unmodified in API responses;
Synesis authority weights affect ordering only.

Tune graph fanout with:

- `SYNESIS_NORNIC_GRAPH_DEPTH`
- `SYNESIS_NORNIC_EDGE_TYPES`
- `SYNESIS_NORNIC_HTTP_URL`
- `SYNESIS_RAG_OVERFETCH_MIN`
- `SYNESIS_RAG_OVERFETCH_MAX`

## Runtime Profiles

NornicDB pod runtime profile:

```bash
NORNICDB_RUNTIME_PROFILE=cpu-bge
```

GPU/accelerated deployments can override with `cuda-bge` or `metal-bge`.
The planner also records `SYNESIS_NORNIC_RUNTIME_PROFILE` as retrieval metadata;
keep it aligned with the database pod profile when changing hardware class.

## Content Pack Imports

SynPack v2 content packs are installed with the NornicDB bulk importer by
default. The content-pack job reads the graph-native `nodes/`, `edges/`, and
`vectors/` artifacts and writes them through batched Bolt `UNWIND` statements.
This keeps large packs off the old row-by-row loader.

Useful controls:

- `SYNESIS_CONTENT_PACK_IMPORT_BACKEND=auto` selects the bulk importer for v2 or
  large packs.
- `SYNESIS_CONTENT_PACK_RUNNING_STALE_MINUTES` controls when Admin marks a
  claimed content-pack install as retryable after the worker disappears or
  exceeds its job deadline. The default is 180 minutes.
- `SYNESIS_NORNIC_BULK_NODE_BATCH_SIZE` controls chunk node batches with
  embeddings.
- `SYNESIS_NORNIC_BULK_META_NODE_BATCH_SIZE` controls non-vector metadata node
  batches.
- `SYNESIS_NORNIC_BULK_EDGE_BATCH_SIZE` controls relationship batches.
- `SYNESIS_NORNIC_BULK_RETRY_ATTEMPTS` and
  `SYNESIS_NORNIC_BULK_RETRY_BASE_DELAY` control retry/backoff for transient
  Bolt disconnects during node and relationship batches.
- `SYNESIS_NORNIC_BULK_SUSPEND_VECTOR_INDEX=true` drops only the vector index
  during large bulk imports and recreates it after verification. The id
  constraint stays online so node/edge `MERGE` and `MATCH` operations remain
  indexed.
- `SYNESIS_NORNIC_FAST_NODE_CREATE=true` enables faster create-first writes
  when a content-pack install is replacing an existing pack.

For hosted language packs such as Go, keep NornicDB above the production sizing
baseline (`8Gi` request, `16Gi` limit in the Helm defaults). A `2Gi` limit can
OOM during index rebuild or leave the content-pack runner blocked on Bolt during
bulk import.

If a load fails with `Failed to read from defunct connection`, inspect the
NornicDB pod first. If the previous container state is `OOMKilled` / exit 137,
the Bolt client error is downstream of the server restart. Increase the live
NornicDB resources or lower the bulk batch sizes before retrying the pack.

Manual import test:

```bash
python -m app.cli --mode synpack --synpack-command bulk-load --synpack ./go.synpack --replace
```

## Health

```bash
oc rollout status deployment/synesis-nornicdb -n synesis-rag
oc get svc synesis-nornicdb -n synesis-rag
```

## NornicDB v1.5.5 upgrade

Compose, Helm and Kustomize pin `docker.io/timothyswt/nornicdb-amd64-cpu:v1.5.5`.
The [upstream release](https://github.com/orneryd/NornicDB/releases/tag/v1.5.5)
changes encryption defaults. A fresh store without a database key uses plaintext.
For required encryption, set `NORNICDB_ENCRYPTION=aes-256` and provide
`NORNICDB_ENCRYPTION_PASSWORD` through a secret before first startup. Retain
the original cipher and key material for existing stores. Database credentials
and encryption keys serve different purposes.

### Existing stores

1. Stop writers and shut down the old server cleanly. Back up the entire data
   directory, including the WAL and snapshots, and verify the backup. Rehearse
   against a copy with the same credentials and encryption material.
2. Configure [TLS](#kubernetes-tls) or follow the [Compose guide](LOCAL_COMPOSE.md).
   Check any pinned image overrides in `.env` or Helm values.
3. A v1.2.3 store requires a **one-way storage migration**. On the copy,
   authorize a single v1.5.5 startup with `--upgrade-storage` or
   `NORNICDB_UPGRADE_STORAGE=true`. With Helm, add the flag to
   `workloads.nornicdb.args` alongside any existing arguments. Allow disk space
   and time for compaction and derived search index rebuilds. Remove the flag
   for subsequent starts. [Storage compatibility](https://github.com/orneryd/NornicDB/blob/v1.5.5/docs/operations/recovery-format-compatibility.md)
4. Compare pack counts, typed relationships, and vector self-query results
   with the old store. Confirm an authenticated Planner lookup returns the
   expected source revision and citation. Repeat the checks after a restart.
   Roll back by restoring the complete pre-upgrade backup with the original
   image. Keep the upgraded copy separate.

### Kubernetes TLS

Provision these resources before installing the chart or raw manifests.
Use your actual namespaces and service DNS name if customized.

- In `synesis-rag`, create a TLS Secret named `synesis-nornicdb-tls` with
  `tls.crt` (server chain) and `tls.key`. The certificate must cover
  `synesis-nornicdb.synesis-rag.svc.cluster.local`.
- In `synesis-admin`, `synesis-planner`, and `synesis-rag`, create a ConfigMap
  named `synesis-nornicdb-ca` with key `ca.crt`. Include the normal system CA
  bundle and the issuing CA. Python also uses this bundle for other HTTPS
  requests. Keep the server private key exclusively in the server Secret.
- Helm manages `synesis-nornicdb-auth`. With raw manifests, provision that
  Secret in the client and database namespaces with matching `username`,
  `password`, and `auth` (`username:password`) entries.

The image defaults to unauthenticated testing. Synesis explicitly enables
authentication, disables wildcard CORS, and requires TLS for Bolt on 7687
and HTTPS on 7473. [Upstream authenticated setup](https://github.com/orneryd/NornicDB/blob/v1.5.5/docs/start.md)

### SynPack verification

From the indexer environment, set `SYNESIS_NORNIC_URI` to the trusted
`bolt+s://` endpoint, provide the user and password, and select an installed
pack. A stored-vector probe needs no running model.

```bash
python -m app.cli --mode synpack --synpack-command diagnose --pack-id go-latest
python -m app.cli --mode synpack --synpack-command diagnose-vector-index --pack-id go-latest
```

Check that the sample is a 1,024-dimensional chunk and that its own ID and
pack appear among the nearest hits. Set `SYNESIS_NORNIC_VECTOR_INDEX`
consistently across services before creating the index. Renaming an environment
variable does not rename an existing index.

### Retrieval experiments

The Planner requests only the SynPack node ID property (`id`) from candidate nodes
and loads the evidence through scoped Bolt queries. Native text search can
return BM25 hits even when no query embedder is configured. Inspect vector
and BM25 ranks before treating a run as hybrid. The CPU image alone does
not provision a BGE-M3 model.

Two follow-up trials can use the [native search API](https://github.com/orneryd/NornicDB/blob/v1.5.5/docs/user-guides/hybrid-search.md).
First, compare field-specific BM25 indexing against all properties on symbol
and version queries. Then evaluate relationship search on questions about
dependencies and callers. Check both endpoints against the caller’s scope
before returning any edge. Track recall, citation accuracy, and latency on
the same pack revision.

## Fresh reset for disposable pack tests

The commands below destroy test data. Use them only on an expendable test deployment.

Use the 1.5.5 load-test override when you want cold BM25/vector indexes during
bulk ingestion. Synesis pins
`docker.io/timothyswt/nornicdb-amd64-cpu:v1.5.5` and annotates the workload with
the corresponding GitHub release URL. Override the repository only when using
another upstream architecture/runtime image.

```bash
helm upgrade synesis charts/synesis \
  --namespace default \
  --reuse-values \
  -f charts/synesis/examples/values-aks-nornicdb-v1.5.5-load-test.yaml
```

To reset the graph store before reloading a pack, scale NornicDB down, delete
only its data PVC, then scale it back up:

```bash
kubectl -n synesis-rag scale deployment/synesis-nornicdb --replicas=0
kubectl -n synesis-rag delete pvc synesis-nornicdb-data
kubectl -n synesis-rag scale deployment/synesis-nornicdb --replicas=1
kubectl -n synesis-rag rollout status deployment/synesis-nornicdb
```

For the raw Kustomize deployment, the PVC name is `nornicdb-data` instead of
`synesis-nornicdb-data`:

```bash
kubectl -n synesis-rag delete pvc nornicdb-data
```

## Data Model

The content graph stores `ContentNode` nodes and semantic edges such as
`CONTAINS`, `DEFINES`, `CALLS`, `IMPORTS`, and `REFERENCES`. Version selection
uses `source_version`, `commit`, `branch`, `valid_from`, and `valid_to`.
