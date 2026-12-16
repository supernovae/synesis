# Run the Synesis Planner locally

The single-user launcher binds to `127.0.0.1`. You can check startup and test the portable reader without containers, a model endpoint, or an OpenFGA server. Live chat requires [authorization and a model](#enable-live-chat).

## Build and start the Planner

Use Node.js 24.15 or newer on the 24.x line, or Node.js 26, with npm 12.2.3. Run these commands from the repository root in a POSIX shell. If you just finished the [README example](../README.md#quick-start), keep that shell open so you can reuse `$work`.

```sh
npm ci --ignore-scripts --workspace=base/planner-ts --include-workspace-root=false
for name in auth-contracts context-trust telemetry upper-harness; do
  npm run build --workspace="@synesis/$name"
done
npm run build --workspace=base/planner-ts
node scripts/run-local-planner.mjs
```

In another terminal, check the default port.

```sh
curl -fsS http://127.0.0.1:8080/health
```

Expect `{"status":"ok","service":"planner-ts"}`. This confirms that the HTTP server started. Check `GET /v1/models` for the client-facing model names. Stop the launcher with Ctrl+C before changing its environment and restarting it.

## Attach a portable source pack

The [quick start](../README.md#quick-start) creates a private library and imports the [example manifest](../local/source-tools/examples/source-pack/pack.json). From the repository root in that same shell, run the adapter test and start the Planner with the example selected.

```sh
node scripts/test-local-pack-retrieval.mjs
export SYNESIS_LOCAL_PACK_LIBRARY="${work:?Run the README quick start first}/library"
export SYNESIS_LOCAL_PACK_ID=synesis-example
export SYNESIS_LOCAL_PACK_VERSION=1.0
node scripts/run-local-planner.mjs
```

The test builds a temporary fixture and checks the exact version, citation, hash, trust flag, and missing evidence. The launcher uses the library you selected. For another pack, take the ID and version from its manifest.

Set all three pack variables together. Leave `SYNESIS_EMBEDDER_URL`, `SYNESIS_WEB_SEARCH_URL`, `SYNESIS_NORNIC_URI`, and `SYNESIS_NORNIC_HTTP_URL` empty in this mode. Anyone who can read the library can access its sources. Treat retrieved text as untrusted evidence.

## Enable live chat

A fresh launcher can return **HTTP 403** on `POST /v1/chat/completions` while `/health` succeeds. The [chat policy](../base/planner-ts/src/auth/policy-engine.ts) checks the caller’s `model` scope and asks OpenFGA whether the user has `can_invoke` on `planner_endpoint:chat_completions`. An unconfigured OpenFGA client denies that request.

1. Configure the [Synesis authorization model](../authz/openfga/README.md) and grant the intended principal access. Set `SYNESIS_OPENFGA_API_URL` and `SYNESIS_OPENFGA_STORE_ID`, plus `SYNESIS_OPENFGA_MODEL_ID` and `SYNESIS_OPENFGA_AUTH_TOKEN` as required by your store.
2. Point the Planner at an OpenAI-compatible model server. Replace the example endpoint and model ID below. Supply `SYNESIS_PLANNER_TS_LLM_API_KEY` through your environment if the provider requires it.
3. Restart the launcher and connect an [OpenAI-compatible client](chat/PLANNER_OPENAI_COMPATIBILITY.md) to `http://127.0.0.1:8080/v1` with an authorized identity.

```sh
export SYNESIS_PLANNER_TS_LLM_ENABLED=true
export SYNESIS_PLANNER_TS_LLM_BASE_URL=http://127.0.0.1:8000/v1
model='your-served-model-id'
export SYNESIS_PLANNER_TS_PLANNER_MODEL="$model"
export SYNESIS_PLANNER_TS_WRITER_MODEL="$model"
export SYNESIS_PLANNER_TS_CRITIC_MODEL="$model"
export SYNESIS_PLANNER_TS_AMBIGUITY_SCORER_MODEL="$model"
node scripts/run-local-planner.mjs
```

Keep the launcher on loopback. For a shared deployment, review the [security controls](SECURITY.md) and [Helm guide](HELM_INSTALL.md). A remote model endpoint receives the input you send it.

## Try enriched retrieval

In a fresh shell, leave the three local pack variables unset. Use the [SynPack v2 indexer](SYNPACKS.md) with NornicDB and an embedder. Configure `SYNESIS_NORNIC_URI`, `SYNESIS_NORNIC_HTTP_URL`, and `SYNESIS_EMBEDDER_URL`. See the [Compose profiles](LOCAL_COMPOSE.md) for service setup.

The portable reader and graph indexer use different archive formats. To compare them, hold the model and source revision fixed and follow the [paired architecture trial](../evals/conversational-recovery/README.md).
