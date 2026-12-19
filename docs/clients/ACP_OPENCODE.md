# Synesis + OpenCode (ACP)

[OpenCode](https://opencode.ai) can run agents via **`acp`** (Agent Client Protocol). Use **`synesis-relay-acp`** to connect OpenCode to your **Synesis coder** (`relay-ts`) deployment.

## Prerequisites

- [ACP overview and env vars](ACP_SYNESIS.md)
- OpenCode CLI installed and `opencode acp` (or equivalent) available per upstream docs.

## Build the bridge

```bash
cd base/relay-ts && npm install && npm run build
```

## OpenCode configuration

Register the Synesis bridge as an ACP provider. The exact file format follows OpenCode’s schema; typically you specify:

- **Type**: `acp` or external command (per OpenCode version).
- **Command**: `node`
- **Args**: path to `base/relay-ts/dist/acp/synesis-relay-acp.js`
- **Env**:

```bash
SYNESIS_RELAY_URL=https://coder.example.com
SYNESIS_RELAY_TOKEN=<your-pat>
SYNESIS_RELAY_MODEL=synesis-core   # optional
# optional — extended thinking: SYNESIS_RELAY_ACP_ENABLE_THINKING=true
# optional — hide reasoning block in transcript: SYNESIS_RELAY_ACP_INCLUDE_REASONING=false
```

Replace the URL with your real coder HTTPS origin (no `/v1` suffix).

## Experience

- OpenCode drives the session; the bridge maps ACP `prompt` to Relay `POST /v1/chat/completions` and streams assistant text to the ACP client as chunks.
- **Tools**: Model-proposed tools appear as ACP `tool_call` updates; OpenCode must execute and return results according to its ACP flow.
- For HTTP-based OpenCode profiles (if supported), you can alternatively point at `https://coder.example.com` with Anthropic-compatible headers — see [CLAUDECODE.md](CLAUDECODE.md) for header patterns.

## Troubleshooting

- **Binary not found**: Use absolute path to `node` and the built `synesis-relay-acp.js`.
- **401**: Regenerate PAT with `coder` scope.
- **CORS / edge**: Browser-based OpenCode UIs use HTTPS; subprocess ACP only needs outbound HTTPS to `SYNESIS_RELAY_URL` ([Cloudflare](../CLOUDFLARE_EDGE_HARDENING.md)).
