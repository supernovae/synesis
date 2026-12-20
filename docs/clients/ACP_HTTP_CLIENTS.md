# Synesis clients: HTTPS first (no ACP subprocess)

These clients integrate with Synesis **coder** using **HTTPS** and an **API key** (Anthropic-compatible `POST /v1/messages` or OpenAI-compatible `POST /v1/chat/completions`). You do **not** need **`synesis-relay-acp`** unless you explicitly want an ACP stdio bridge for another tool.

Typical HTTPS-first tools include **Claude Code**, **Cursor**, **VS Code** extensions (Continue, Cline, Copilot-compatible setups), **Roo Code**, and OIDC-capable harnesses such as **Pi**. Setup follows the same base URL and auth pattern as [Claude Code on coder](CLAUDECODE.md); use each product’s UI to set **API base URL** / **override endpoint** and **API key** or OIDC bearer token.

## Environment pattern

- **Base URL**: `https://<your-coder-host>` (no `/v1`).
- **Auth**: Synesis PAT with **`coder`** scope (`x-api-key` or provider-specific token field), or a Keycloak access token issued to public client **`synesis-harness`** when Relay has OIDC enabled.
- **Model**: Tier names such as `synesis-pulse`, `synesis-core`, `synesis-horizon` where supported.

OIDC harness settings:

- **Discovery URL**: `https://<keycloak-host>/realms/synesis/.well-known/openid-configuration`
- **Client ID**: `synesis-harness`
- **Flow**: Authorization Code + PKCE (`S256`) or Device Authorization Grant
- **Required role**: `synesis-user`, `synesis-org-admin`, or `synesis-admin`

**Reasoning / thinking:** OpenAI-style clients that support it should set **`enable_thinking`** (and rely on Admin tier defaults where configured). On **`POST /v1/chat/completions`**, streaming responses can include **`delta.reasoning_content`** alongside **`delta.content`**; non-stream responses can include **`message.reasoning_content`**. The Anthropic route **`POST /v1/messages`** uses native **`thinking` / `thinking_delta`** SSE blocks instead (see [CLAUDECODE.md](CLAUDECODE.md)). For the ACP stdio bridge (non-stream OpenAI only), see [ACP_SYNESIS.md](ACP_SYNESIS.md).

## When to use ACP instead

Use [ACP_SYNESIS.md](ACP_SYNESIS.md) and the per-editor ACP pages (**Zed**, **JetBrains**, **OpenCode**, **Neovim**) when the tool only speaks **Agent Client Protocol** over stdio, not raw HTTPS.

## Cloudflare

See [Cloudflare Edge Hardening](../CLOUDFLARE_EDGE_HARDENING.md) for WAF, tunnels, and HTTPS behavior. ACP subprocesses still call the same **`SYNESIS_RELAY_URL`** over HTTPS from your machine.

## Tool results and debugging

OpenAI-compatible HTTPS clients should use normal Chat Completions tool fields:
request `tools` / `tool_choice`, assistant `tool_calls`, and follow-up
`role: "tool"` messages. Relay normalizes common OpenAI-compatible client shapes
from Cursor, VS Code extensions, Roo/OpenCode-style clients, Codex CLI-style
payloads, Windsurf, and small homegrown harnesses into the same internal tool
pipeline. Claude Code is the exception: it should use the Anthropic Messages
route documented in [CLAUDECODE.md](CLAUDECODE.md).

Workspace MCP tools such as `run_build`, `run_test`, and `run_lint` return **structured fields** (`summary`, `errorLines`, `errors`, `nextActions`, capped `stdout`/`stderr`) so models can target fixes without pasting full logs. For **complete** command output (e.g. long `go test` traces), rely on the **client transcript** or local terminal where the agent ran the command—server logs may not include every byte of stderr. Use request/correlation IDs from responses when correlating with Relay logs.

For Claude/OpenAI session stalls tied to tool-call resume history, use the Relay upstream diagnostics playbook in [Claude Code with Synesis Coder](CLAUDECODE.md#upstream-error-playbook-vercel-ai-sdk).

## Web search: native Claude Code vs Synesis

Claude Code’s own **Web Search** UI is not Synesis SearXNG. Grounded web search that appears in **Admin → Integrations → Web Search** and in Planner metrics uses MCP tools **`synesis_web_search`** / **`web_search`** (or Relay server-side injection on the OpenAI non-stream path). See [Web Search Provenance](WEB_SEARCH_PROVENANCE.md#claude-code-vs-synesis-synesis_web_search).
