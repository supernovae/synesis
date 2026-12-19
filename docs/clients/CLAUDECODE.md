# Claude Code with Synesis Coder

This guide explains how to connect Claude Code to the Synesis **coder frontend**
(`relay-ts`) and what to expect from the protocol.

## Terminology

- **Coder frontend**: `relay-ts` for IDE/agent workflows (Claude Code, Cursor, Codex CLI, etc.).
- **Chat frontend**: Planner OpenAI surface for conversational apps and UIs (for example Open WebUI or custom chat apps).

## Prerequisites

- Synesis coder frontend (`relay-ts`) deployed and reachable, for example:
  `https://coder.synesis.example.com`
- A Synesis PAT with `coder` scope from Admin > Security > PATs, or an OIDC access token for client `synesis-harness` when Relay OIDC is enabled.

## Quick start

```bash
# Base URL should point to your Relay TS host (no /v1 suffix)
export ANTHROPIC_BASE_URL="https://coder.synesis.example.com"

# Synesis PAT with coder scope, or an OIDC access token from client synesis-harness
export ANTHROPIC_AUTH_TOKEN="your-synesis-pat"

# Optional, but useful for model picker clarity
export ANTHROPIC_CUSTOM_MODEL_OPTION="synesis-core"
export ANTHROPIC_CUSTOM_MODEL_OPTION_NAME="Synesis Core"
export ANTHROPIC_CUSTOM_MODEL_OPTION_DESCRIPTION="Synesis balanced coder tier"

claude
```

## Protocol and endpoints

Claude Code speaks Anthropic Messages format and should target:

- `POST /v1/messages` on `relay-ts` (coder frontend)

`relay-ts` also exposes OpenAI-compatible endpoints (`/v1/chat/completions`) for
other coder clients, but Claude Code should stay on `/v1/messages`.

Relay accepts Claude Code's native Anthropic tool shape: assistant
`tool_use` blocks followed by user `tool_result` blocks. The route normalizes
that history into Relay's canonical tool pipeline before tier routing and model
adapter processing, so Claude Code does not need OpenAI-style `tool_calls`.

## Extended thinking / reasoning (streaming)

When the upstream model emits separate reasoning (Vercel AI SDK **reasoning** stream parts), Relay maps that to the Anthropic **Messages** SSE shape your client expects:

- **`thinking` blocks** — `content_block_start` / `content_block_delta` with `type: "thinking"` and `thinking_delta` updates, then `content_block_stop`.

The request may include Anthropic fields Relay forwards to the provider, such as **`thinking`** and **`enable_thinking`**, and tier **sampling defaults** (Admin model registry) can set `enable_thinking` for thinking-capable tiers.

For the **OpenAI** surface (other tools), the same engine exposes **`reasoning_content`** on streaming and non-stream responses instead of the Anthropic block types. See [CLIENTS.md](CLIENTS.md) and `base/relay-ts/README.md`.

## Model tier mapping

Relay exposes three client-facing coder tiers:

- `synesis-pulse` (haiku-class)
- `synesis-core` (sonnet-class, default)
- `synesis-horizon` (opus-class)

**How a request picks a tier** (in order):

1. **Explicit Synesis tier** — if `model` is exactly `synesis-pulse`, `synesis-core`, or `synesis-horizon`, that tier is used (subject to high-risk rules that block choosing Pulse alone).
2. **Short names (including Claude Code `/model`)** — exact match, case-insensitive: `pulse`, `core`, `horizon` (maps to the three Synesis tiers), or the **Admin role-style** ids `coder-pulse`, `coder-core`, `coder-horizon` (same mapping). For example, `/model horizon` → `synesis-horizon`, `/model coder-horizon` → `synesis-horizon`.
3. **Claude-style model id** — if `model` contains family substrings, Relay maps it to a tier the same way: `haiku` → Pulse, `sonnet` → Core, `opus` → Horizon. Optional word aliases: `tiny` / `small` → Pulse, `medium` / `balanced` → Core, `large` → Horizon.
4. **Server map override** — set `SYNESIS_RELAY_CLAUDE_TIER_MAP` on Relay to a JSON object of substring needles → tier (e.g. `{"my-beta":"synesis-pulse"}`). Longer keys win before built-in family rules.
5. Otherwise **phase and evidence routing** applies (implementation vs planning vs validation, risk, recall, etc.).

For a **fixed** tier name in the Claude Code picker regardless of Anthropic labels, use `ANTHROPIC_CUSTOM_MODEL_OPTION=synesis-core` (or `synesis-pulse` / `synesis-horizon`) as in the quick start.

## Listing models

- **In Claude Code**: use the client’s `/models` **slash command** in the terminal UI. That is not a shell executable; do not run it with Bash.
- **Over HTTP**: `GET https://<your-coder-host>/v1/models` returns an OpenAI-style list whose `id` values are the three Synesis tier names (discovery does not require auth; `POST /v1/messages` still requires your PAT).

## API-equivalent Claude commands (server-side)

Relay now exposes authenticated command-compat endpoints for clients that want
server-side command behavior without relying on local proxy logic.

- `GET /v1/claude/bootstrap?preset=default|go-strict|ts-strict|python-strict`
  - Returns a versioned `CLAUDE.md` template payload.
- `GET /v1/claude/model-resolution?model=<id>`
  - Returns the resolved Synesis tier (`synesis-pulse|synesis-core|synesis-horizon`) and resolution reason.
- `POST /v1/claude/commands/execute`
  - Command envelope for `init`, `model`, and `compact`.
  - Includes structured fallback for unsupported commands (`supported=false`) and whether a command is likely client-local.

Example:

```bash
curl -sS -H "Authorization: Bearer $ANTHROPIC_AUTH_TOKEN" \
  "https://<your-coder-host>/v1/claude/bootstrap?preset=default"
```

```bash
curl -sS -H "Authorization: Bearer $ANTHROPIC_AUTH_TOKEN" \
  "https://<your-coder-host>/v1/claude/model-resolution?model=claude-sonnet-4-5"
```

## Key relay-ts settings

These are the most relevant runtime controls for Claude Code behavior:

- `SYNESIS_RELAY_CLAUDE_TIER_MAP` (optional JSON: substring needle → `synesis-pulse` | `synesis-core` | `synesis-horizon`)
- `SYNESIS_RELAY_CLAUDE_TOOL_SEARCH_MODE` (`disable` or `passthrough`)
- `SYNESIS_RELAY_SORTED_TOOLS_ENABLED` (default `true`)
- `SYNESIS_RELAY_JITTER_BUFFER_ENABLED` (default `true`)
- `SYNESIS_RELAY_DEBUG_PROTOCOL` (default `false`)
- `SYNESIS_RELAY_CONSECUTIVE_TOOL_CALLS_LIMIT`
- `SYNESIS_RELAY_STAGNANT_TOOL_CYCLES_LIMIT`
- `SYNESIS_RELAY_TOOL_LOOP_NO_USER_ACK_LIMIT`
- `SYNESIS_RELAY_TOOL_LOOP_SOFT_FAIL_ENABLED`

The last four control loop safety. Current default behavior is soft-fail first
for recoverable loops, with hard-stop only for genuine runaway patterns.

## Conversation scoping

For Claude requests, conversation identity resolves in this order:

1. `metadata.synesis_conversation_id`
2. `metadata.conversation_id`
3. `metadata.session_id`
4. `x-synesis-conversation-id` header

If none are provided, requests share a user+client scoped session.

## Workspace and execution context (optional)

Relay-ts can merge structured **project** and **shell** paths into the model context so tiers (for example Qwen3) anchor file tools. Full field names and precedence are in [SESSION_EXECUTION_CONTEXT.md](SESSION_EXECUTION_CONTEXT.md).

**Headers (HTTP)**

| Header | Meaning |
|--------|---------|
| `x-synesis-project-root` | Repository / workspace root (absolute path on the client) |
| `x-synesis-workspace-root` | Same as `x-synesis-project-root` (backward compatible) |
| `x-synesis-shell-cwd` | Current task directory (often `pwd`) |

**Anthropic `metadata` (same keys, snake_case)**

- `synesis_project_root`, `synesis_shell_cwd`
- Optional: `synesis_runtime` (`platform`, `os_version`, `shell`), `synesis_git_summary`, `synesis_client_model_label`, `synesis_knowledge_cutoff`

Claude Code does **not** send these by default. Use a [Claude Code hook](https://code.claude.com/docs/en/hooks) or a small reverse proxy in front of `ANTHROPIC_BASE_URL` to attach headers or merge `metadata` on each `POST /v1/messages` (for example set `x-synesis-project-root` from `git rev-parse --show-toplevel` and `x-synesis-shell-cwd` from `pwd`).

### Synesis reference hook and proxy (optional)

The repository ships a copy-paste bundle under **[`clients/claude-code/`](../../clients/claude-code/)** (not under `docs/`, so raw GitHub URLs stay short):

- **`synesis-context-hook.sh`** — runs on **SessionStart** and **CwdChanged**; writes **`.claude/synesis-context.json`** with `synesis_project_root`, `synesis_shell_cwd`, `synesis_runtime`, and optional `synesis_git_summary`. On SessionStart it also adds `additionalContext` for the local model (this does **not** replace Relay metadata on the wire).
- **`settings.json.snippet`** — merge into `.claude/settings.json` after installing the script to `.claude/hooks/`.
- **`synesis-anthropic-proxy.mjs`** — optional local **HTTP** proxy on `127.0.0.1` that reads the sidecar file and **merges** those fields into `metadata` on each `POST /v1/messages` (and `/v1/chat/completions`) before forwarding to your real **`SYNESIS_UPSTREAM`** Relay URL. Point **`ANTHROPIC_BASE_URL`** at the proxy (keep **`ANTHROPIC_AUTH_TOKEN`** as your Synesis PAT).

Hooks alone cannot set HTTP headers or API `metadata`; the proxy closes the loop for Relay-ts. Requires **`jq`**. See **[`clients/claude-code/README.md`](../../clients/claude-code/README.md)** for install steps, fixtures, and security notes.

**Server-side**

- `SYNESIS_RELAY_SESSION_PATH_HINTS_IN_WORKING_FRAME` (default `true`): echo `project_root` / `shell_cwd` inside `<WORKING_FRAME>` when provided.
- Native file-tool paths retain their target identity; the legacy `SYNESIS_RELAY_FILE_TOOL_PROJECT_ROOT_ENFORCE` flag does not relocate them. Optional proxy path checks use the [current path policy](../coder/RELAY_PATH_SANDBOX.md).

## Bash and directory containment

Native Claude Code tool calls are returned to the client for execution. Relay also has separate server-side MCP/tool services; their permissions are configured independently. **Hard** rules on `cd`, destructive `rm`, or leaving the repo must be enforced on the machine that runs tools—for example a `PreToolUse` hook in Claude Code that blocks or rewrites commands. See the [hooks reference](https://code.claude.com/docs/en/hooks).

## Plan file handling

The native client owns plan mode, plan-file location and permission prompts.
Relay recognizes some plan-path patterns and can annotate successful reads,
retain selected plan content, and record continuity metadata. These mechanisms
are implemented in [plan-file guardrails](../../base/relay-ts/src/planning/plan-file-guardrails.ts)
and the [tool-result reducer](../../base/relay-ts/src/reduction/tool-result-reducer.ts).

Recognized plan reads receive protection in several reduction paths, but that
is not a guarantee of unlimited retention through every budget or client-side
compaction step. A cache/dedup stub does not contain the original plan. Recovery
hints still require an available tool and valid permissions; stored continuity
metadata does not prove the file exists or is current.

Model shims no longer treat successful rereads alone as failure. Independently
configured plan/governor controls can still intervene; inspect session events
when diagnosing those decisions. See [governor behavior](../coder/GOVERNOR_HARNESS.md)
and the [model compatibility guide](../model-compatibility.md).

Plan paths do not bypass the optional proxy path policy or the native client
sandbox. Configure any needed external plan directory through trusted policy.

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `Missing required header: anthropic-version` | Non-Claude client shape or raw call missing header | Use Claude Code client or include required Anthropic headers |
| `401 Unauthorized` | Missing/invalid PAT | Regenerate PAT with `coder` scope |
| Tool search not working | Default `disable` mode | Set `ENABLE_TOOL_SEARCH=true` client-side and `SYNESIS_RELAY_CLAUDE_TOOL_SEARCH_MODE=passthrough` server-side |
| Loop message asking for guidance | Safe-fail loop guard triggered | Provide one corrective user instruction (tool install, alternate command, narrower repair plan) |
| `API error: 502` with a **Cloudflare** HTML page (e.g. “bad gateway”, Ray ID) | **Not** tier resolution inside Relay: Cloudflare could not get a good response from the **origin** (Relay/LB), or the origin **timed out**. `synesis-horizon` is not a special case in code — the same 502 can appear for any path if the edge is unhealthy. | 1) From your machine, verify Relay answers with JSON: `curl -sS -H "Authorization: Bearer $ANTHROPIC_AUTH_TOKEN" "https://<host>/v1/claude/model-resolution?model=synesis-horizon"` (expect `claude_model_resolution` JSON). 2) If that fails, check **`synesis-yarn` pods** and the **Route/ingress** behind `coder.kybern.dev` (readiness, restarts, Cloudflare **origin** pool / tunnel). 3) If GET works but chat fails after selecting Horizon, check **Admin → model registry**: `coder-horizon` / `synesis-horizon` must point to a **reachable** OpenAI-compatible endpoint; a broken **upstream** for that tier can surface as 502 on `POST /v1/messages` with a JSON `upstream_error` from Relay, or 502 at the edge if the pod crashes mid-request. 4) Optional: use the repo **[`clients/claude-code/synesis-anthropic-proxy.mjs`](../../clients/claude-code/synesis-anthropic-proxy.mjs)** — it can replace **HTML** error pages from the edge with a short **JSON** error so the CLI does not dump a full Cloudflare page. |

## Important boundary: slash commands vs API

Claude Code slash commands (for example `/init`, `/model`, `/compact`) are part
of the client UX. Synesis cannot intercept keystrokes from the Claude terminal
UI directly. The endpoints above are API equivalents that wrappers/integrations
can call explicitly.

## Related docs

- [Synesis Claude Code hook + proxy (repo `clients/claude-code/`)](../../clients/claude-code/README.md)
- [Session execution context contract](SESSION_EXECUTION_CONTEXT.md)
- [Client setup overview](CLIENTS.md)
- [Relay TS runtime](../../base/relay-ts/README.md)
