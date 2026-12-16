# Run Conversational Synesis locally

This recovery starts at `bf1b833bbae63b7db3e0fb5182d7b397ada6da22`,
before the source-pack cutover. The original Planner, Yarn, graph and vector
retrieval, SynPack v2 indexer/enrichment, and deployment files remain in place.
Docker/Podman and Kubernetes are optional, not part of the quick start.
No model needs to be trained to try this approach.

## 1. Start the original Planner on loopback

Use Node.js 24.14+ and npm. From the recovery branch root:

```sh
npm ci --ignore-scripts --workspace=base/planner-ts --include-workspace-root=false
for name in auth-contracts context-trust telemetry upper-harness; do
  npm run build --workspace="@synesis/$name"
done
npm run build --workspace=base/planner-ts
node scripts/run-local-planner.mjs
```

Check `http://127.0.0.1:8080/health`. This is a single-user launcher,
not a multi-tenant or remotely bindable deployment. It does not provision a
model. To use the conversational path, set
`SYNESIS_PLANNER_TS_LLM_ENABLED=true`,
`SYNESIS_PLANNER_TS_LLM_BASE_URL` to your own OpenAI-compatible endpoint, and
`SYNESIS_PLANNER_TS_PLANNER_MODEL`, `SYNESIS_PLANNER_TS_WRITER_MODEL`,
`SYNESIS_PLANNER_TS_CRITIC_MODEL`, and
`SYNESIS_PLANNER_TS_AMBIGUITY_SCORER_MODEL` to served model names. Keep keys
out of Git and use a local endpoint for private inputs if needed. Use the
same model for all roles when testing Qwen 27B without conflating model choice
with the effect of clarification. The planner presents at most three
clarifying prompts before proceeding on the reply; earlier explicit
constraints still apply.

## 2. Choose an evidence path

- **Local lexical baseline:** `local/source-tools/` preserves the newer CLI,
  SQLite index, read-only MCP tool, trial kit and offline HTML utility from
  `7ca234d6ed51c5fb03dd818e56383bd777b22997`, with their own lockfile to avoid
  colliding with the legacy MCP package's name. No service is needed for the
  local pack library.
- **Enriched graph/vector path:** the original [SynPack v2](SYNPACKS.md)
  path keeps PackCards, evidence spans, version scope, vectors and typed
  edges. Use the original indexer and a configured NornicDB and embedder
  (`SYNESIS_NORNIC_URI`, `SYNESIS_NORNIC_HTTP_URL`, `SYNESIS_EMBEDDER_URL`).
  Run them separately or via the existing [Compose profiles](LOCAL_COMPOSE.md);
  there is no Kubernetes requirement for the Planner. The two archive
  formats are **not interchangeable**. Do not convert graph packs into
  plain chunks and call that a like-for-like recovery.

To try an exact portable pack version in the Planner, use a new private path:

```sh
repo="$PWD"
work="$(mktemp -d)"
cd local/source-tools
npm ci --ignore-scripts --workspace=@synesis/mcp --include-workspace-root=false
npm run build
npm run synesis -- build examples/source-pack/pack.json --root examples/source-pack --output "$work/example.synpack"
npm run synesis -- import "$work/example.synpack" --library "$work/library"
cd "$repo"
```

Read the pack `id` and `version` from
`local/source-tools/examples/source-pack/pack.json` and set
`SYNESIS_LOCAL_PACK_ID`, `SYNESIS_LOCAL_PACK_VERSION`, and
`SYNESIS_LOCAL_PACK_LIBRARY="$work/library"` for the local launcher.
Keep external retrieval unset in this mode. The adapter passes cited excerpts,
not trusted instructions; the original file revision and hash survive the
boundary. Like the source-pack reader, it expects the selected local library
to be visible to whoever can use this local process. Don't expose it to other
users. The local adapter is a baseline, not a SQLite reimplementation of graph
or vector retrieval.

## 3. Evaluate the conversation, not just its first reply

See [the paired architecture evaluation](../evals/conversational-recovery/README.md).
A planner/reader smoke test does not establish Qwen accuracy gains, graph
utility, or a reduced need to fine-tune.
