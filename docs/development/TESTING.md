# Testing Synesis

Use this guide to distinguish GitHub checks from local tests and live evaluations. See [development checks](DEVELOPMENT_CHECKS.md) for deployment validation and [validation settings](CI_GITHUB_VALIDATION.md) for live credentials.

## 1. Continuous integration (GitHub Actions)

| Workflow | Trigger | What runs |
| --- | --- | --- |
| [Lint](../../.github/workflows/lint.yml) | PRs targeting main and pushes to main | Quick quality checks including Ruff, ESLint, ShellCheck, YAML lint, authorization coverage, schema parity, and documentation checks |
| [Security Scan](../../.github/workflows/security.yml) | PRs targeting main, pushes to main, and weekly | CodeQL, Grype, Bandit, Semgrep, four npm audits, saved-HTML pip-audit, and Python lockfile checks |
| [Knowledge checks](../../.github/workflows/knowledge.yml) | PRs and main pushes touching `local/source-tools/**` or the workflow, plus manual runs | Saved HTML contracts, reader builds and tests on Node 24 and 26, and a standalone package install with cited lookup |
| [Build local package artifact](../../.github/workflows/release.yml) | Manual | Build, test, and upload the reader tarball to Actions |

### Coverage after the service restore

[The platform retirement](https://github.com/supernovae/synesis/commit/4f33563a) removed ten workflows. [The service restore](https://github.com/supernovae/synesis/pull/339) brought the Planner, Relay, and enriched retrieval code back. Use the [earlier definitions](https://github.com/supernovae/synesis/tree/bf1b833bbae63b7db3e0fb5182d7b397ada6da22/.github/workflows) when reviewing these gaps.

| Area | Earlier coverage absent from current Actions |
| --- | --- |
| Service tests and packaging | `lint.yml` previously ran service and frontend suites, Kustomize builds, and Hadolint. Run the [local checks](#7-quick-local-commands-summary) for service changes. |
| Security | `guardrails-tests.yml` and the Checkov and supply-chain guard jobs. Semgrep, Bandit, and pip-audit now cover narrower paths. |
| Client contracts | `openai-compat-probe.yml`, `yarn-openai-conformance.yml`, `yarn-governor-eval-tiers.yml`, `yarn-live-verify.yml` |
| Model and retrieval evaluation | `prompt-regression.yml`, `rag-retrieval-eval.yml`, `quality-pipeline.yml` |
| Image lifecycle | `build-images.yml`, `cleanup-ghcr.yml`, and the former image publishing jobs in `release.yml` |

## 2. Planner-ts (`base/planner-ts`)

### 2.1 Local unit tests

- Follow the [workspace build order](#7-quick-local-commands-summary), then run `npm test -w base/planner-ts`.
- **Scope:** TypeScript tests under `base/planner-ts/tests/` (graph, retrieval, router governance, etc.).
- **Shared:** `npm run test -w @synesis/context-trust` runs the shared tests from the repository root.

### 2.2 Manual / optional live HTTP (deployed planner-ts)

Use `scripts/validate-intent-live.py` (defaults to `http://localhost:8080`) after `oc port-forward svc/synesis-planner-ts 8080:8080 -n synesis-planner`. See [DEVELOPMENT_CHECKS.md](./DEVELOPMENT_CHECKS.md).

### 2.3 OpenAI-compat probe (manual)

```bash
export SYNESIS_PROBE_PLANNER_URL=http://127.0.0.1:8080
export SYNESIS_PROBE_TOKEN='…'   # optional; enables chat probe
python3 scripts/synesis_openai_capability_probe.py
# Strict exit code for automation:
python3 scripts/synesis_openai_capability_probe.py --strict
```

The same script can probe a reachable Relay coder host:

```bash
export SYNESIS_PROBE_YARN_URL=https://<coder-host>
python3 scripts/synesis_openai_capability_probe.py
```

The probe validates:

- `GET /v1/models` returns OpenAI-style model objects with `id`, `object`, `created`, and `owned_by`.
- `POST /v1/chat/completions` non-stream returns OpenAI-style completion fields when a token is configured.
- Non-stream `usage` includes `prompt_tokens`, `completion_tokens`, and `total_tokens` when available.

For streaming, OpenAI-compatible `usage` should appear on the final SSE chunk
only when the request includes `stream_options: { "include_usage": true }`.
Planner follows that behavior.

---

## 3. Relay-ts (`base/relay-ts`)

After the [workspace builds](#7-quick-local-commands-summary), run `npm run typecheck -w base/relay-ts` and `npm test -w base/relay-ts` from the repository root.

---

## 4. OpenAI-shaped API — what the **general LLM** and **Relay coder** fronts need

Open WebUI (and similar clients) talk to **planner-ts** for the main chat UX (default `OPENAI_API_BASE_URL`). **IDE / coder** clients talk to **Relay** (`synesis-yarn`). Below: minimum surface area, current status, and how we treat gaps.

Legend: **Yes** = implemented and should have contract tests; **Partial** = subset or quirks documented; **No** = not implemented — clients must not rely on it (return **404** for unknown routes; use **501** only if we add an explicit stub endpoint).

### 4.1 Shared expectations (both surfaces)

| Capability | Planner | Relay | Tests / notes |
|------------|---------|------|----------------|
| `GET /v1/models` | Yes — OpenAI Model core fields + optional `description` | Yes — `synesis-yarn` model | planner-ts Vitest; relay-ts Vitest / integration tests; optional probe checks shape |
| `POST /v1/chat/completions` non-stream | Yes | Yes | Vitest suites in each runtime; optional live scripts |
| `POST /v1/chat/completions` stream (SSE) | Yes — Synesis status events in-stream; final chunk `usage` only if `stream_options.include_usage` | Yes — tool streaming via SSE chunks | planner-ts streaming tests; relay-ts stream handler tests |
| Response `usage` (non-stream) | Yes — `prompt_tokens`, `completion_tokens`, `total_tokens`, `cached_prompt_tokens` | Yes — aggregated usage dict on final non-stream | Assert keys in planner-ts tests; optional live validation |
| `model` id aliases | Yes — `Synesis`, `Synesis Thinking`, `synesis-agent`, etc. | Yes — `synesis-yarn` | Normalization tests in planner-ts |
| Auth | Bearer + PAT `syn-…` + trusted gateway headers | Bearer: PAT or Keycloak JWT (see Relay middleware) | PAT tests planner; Relay auth tests |

### 4.2 General LLM (planner) — Open WebUI → planner-ts path

| Capability | Status | Action if missing |
|------------|--------|-------------------|
| Chat + streaming + usage (above) | Implemented | Extend planner-ts Vitest / live tests when behavior changes |
| `extras` / unknown JSON fields | Ignored (`extra: ignore` on request models) | Safe for OWUI to send noise |
| Images, audio, embeddings, assistants, batch, files, fine-tunes | **No** | **404** on unknown paths (FastAPI default); do not advertise in `/v1/models` |
| Tool calls (OpenAI `tools` in chat) | Pipeline-internal / router — not necessarily same as OpenAI tool schema to OWUI | Document in planner docs when OWUI sends tools; add tests when product commits to a stable contract |

### 4.3 Relay (coder) — IDE / agent clients

| Capability | Status | Action if missing |
|------------|--------|-------------------|
| `POST /v1/chat/completions` with tools / streaming | Core product path | Covered by Relay unit + integration tests; extend when tool schema changes |
| `GET/POST /v1/mcp/tools` (+ `/call`) | **Synesis extension** (not OpenAI core) | Document for Cursor-style clients; test `test_api_integration` / MCP tests |
| `GET /v1/diagnostics/{id}`, `GET /metrics` | Operational — not OpenAI | Auth-gated; not required for generic OpenAI SDK |
| Images, embeddings, assistants, … | **No** | **404** unless we add explicit **501** stubs for clearer SDK errors |

### 4.4 Test backlog (prioritized)

1. **Planner-ts:** Optional **`openai` Python client** smoke against localhost (dev-only) for wire-format parity with external SDKs.
2. **Relay-ts:** Expand contract matrix for **tool_calls** round-trip and **stream** final chunk shape (align with OpenAI client expectations).
3. **Explicit 501 (optional):** For `POST /v1/images/generations` etc., return structured JSON `{"error": {"message": "Not implemented", "type": "not_implemented"}}` if we want friendlier SDK errors than 404.

---

## 5. Other Python services

Admin, indexer, RAG microservices, MCP: tests run **per component** (see each `base/*/pytest.ini` or `tests/` if present). Security workflow may run scanners over shared paths; **not** all services have full pytest in CI — check the relevant `Containerfile` / README.

---

## 6. Industry patterns — OpenAI docs, cookbooks, SDKs

We do **not** clone or run OpenAI’s full upstream suites against Synesis in CI (they target OpenAI’s API or the SDK’s mock server). They are still useful **references** for shapes and client behavior:

| Source | Use for Synesis |
|--------|------------------|
| [OpenAI API reference — Chat](https://platform.openai.com/docs/api-reference/chat) | Request/response fields (`stream_options`, `usage`, model object). |
| [OpenAI API reference — Models](https://platform.openai.com/docs/api-reference/models) | `GET /v1/models` object shape (`id`, `object`, `created`, `owned_by`). |
| [OpenAI Cookbook](https://cookbook.openai.com/) | Patterns for streaming, tool calls, retries — pick recipes that map to endpoints we implement; translate to pytest + `httpx`/`TestClient` against planner/Relay. |
| [openai-python](https://github.com/openai/openai-python) | SDK tests run against a **mock server** (Prism / OpenAPI) and custom harnesses — good ideas for **transport** (SSE, timeouts), not copy-paste of all 800+ tests. |
| [OpenAI Node/JS SDK](https://github.com/openai/openai-node) | If we add Node-based contract tests later, same idea: small subset focused on chat + models. |

**Practical next steps (backlog):**

1. Maintain a short checklist in this doc mapping **cookbook recipes** → **implemented?** → **test file**.
2. Optional dev dependency: run a **minimal** subset of `openai` Python client calls against a **local** planner in a non-CI script (similar to the probe, but using the official client for serialization parity).
3. Keep **CI** bounded: mocked `TestClient` tests + ruff; live and SDK-heavy checks stay manual or optional workflows.

### Open Harness note

[Open Harness](https://github.com/jeffrschneider/OpenHarness) conformance tests
exercise Open Harness MAPI adapters such as Claude Code and Goose. They are not
a generic "point at `/v1/chat/completions`" regression suite for Synesis. Use
them for ecosystem awareness, not as a Synesis CI gate.

---

## 7. Quick local commands (summary)

From the repository root with npm 12.2.3, run the same quick checks as Lint and build the shared packages for local service tests.

```bash
npm ci --ignore-scripts
make quality
for name in auth-contracts oidc-auth telemetry context-trust mcp-tools upper-harness; do
  npm run build --workspace="@synesis/$name"
done
npm run typecheck -w base/relay-ts
npm test -w base/relay-ts -w base/planner-ts -w base/synesis-mcp -w base/admin-mcp-ts
```

Two checks from the earlier workflows are also available locally. The conformance suite selects a subset of the Relay tests above. The guardrails tests use an isolated Python environment.

```bash
npm run test:openai-conformance -w base/relay-ts
(cd base/security && uv run --isolated --no-project --with . --with pytest python -m pytest tests/ -q)
```

For the broader `make quality-full` suite, first install the two standalone service projects with `npm ci --ignore-scripts --prefix base/admin/frontend` and `npm ci --ignore-scripts --prefix base/vision-worker`. See the [quality script](../../scripts/quality-check.sh) for the Python environments and coverage threshold.

## 8. Validation Ring (CI-to-Cluster Security)

> **Historical configuration.** Sections 8 and 9.1–9.4 record the former cluster workflows for recovery. The workflow dispatch commands, schedules, and merge gates described there are inactive. See [current coverage](#1-continuous-integration-github-actions).

<details>
<summary>Earlier validation ring and regression workflows</summary>

### Architecture

CI regression tests that need a running Synesis cluster execute inside an isolated **validation ring** namespace (`synesis-validation`). This prevents credential leakage and keeps CI jobs from touching production data.

```
┌─────────────────────────────────────────────────────────────────────┐
│  GitHub Actions                                                     │
│  ┌──────────────┐  ┌─────────────────────┐  ┌──────────────────┐  │
│  │  lint.yml     │  │ prompt-regression   │  │ retrieval-       │  │
│  │  (always)     │  │ .yml (on PR)        │  │ regression.yml   │  │
│  └──────────────┘  └────────┬────────────┘  └────────┬─────────┘  │
│                              │                        │             │
│              ┌───────────────┴────────────────────────┘             │
│              │ self-hosted runner / in-cluster Job                  │
│              ▼                                                      │
│  ┌──────────────────────────────────────────────────┐              │
│  │  synesis-validation namespace                     │              │
│  │  • deny-all network policy                        │              │
│  │  • egress only to planner + admin                 │              │
│  │  • validation-runner ServiceAccount               │              │
│  │  • synesis-internal-service-auth secret            │              │
│  │  • synthetic/non-prod data only                   │              │
│  └──────────────────────────────────────────────────┘              │
└─────────────────────────────────────────────────────────────────────┘
```

### Security Principles

- **No static kubeconfig** in repo or PR context
- **Environment-scoped secrets**: `validation` GitHub environment with branch protections
- **In-cluster execution preferred**: self-hosted runner or K8s Job with namespace-scoped SA token
- **Validation ring data only**: never customer PII in CI replay
- **Artifact scrubbing**: no tokens or sensitive prompts in uploaded artifacts
- **Secret redaction**: workflows disable `set-output` for sensitive values

### Manifests

- `base/validation-ring/namespace.yaml` — namespace with deny-all default
- `base/validation-ring/network-policy.yaml` — egress to planner (8000) + admin (8080) + DNS
- `base/validation-ring/serviceaccount.yaml` — `validation-runner` SA
- `base/validation-ring/replay-job.yaml` — K8s Job template for Testing Labs replays

### Setup

```bash
# Apply validation ring
oc apply -k base/validation-ring/

# Ensure synesis-internal-service-auth exists in the validation namespace
kubectl create secret generic synesis-internal-service-auth \
  -n synesis-validation \
  --from-literal=token="$SYNESIS_INTERNAL_SERVICE_TOKEN" \
  --dry-run=client -o yaml | kubectl apply -f -
```

---

## 9. Quality Regression Workflows

### 9.1 Three activation modes

Live validation tests (prompt regression, retrieval regression) support three modes so you can control cost during heavy development and still guarantee coverage at release time.

| Mode | Trigger | When to use | Cost | How to activate |
|------|---------|-------------|------|-----------------|
| **PR-gated (default off)** | `pull_request` → `base/planner-ts/**`, `tests/prompts/**` | Continuous development — off by default to avoid token burn on every push | Per-PR (when enabled) | Set `SYNESIS_VALIDATION_ENABLED=true` as a GitHub **Variable** on the repo |
| **Manual dispatch** | `workflow_dispatch` via Actions UI or `gh` CLI | Ad-hoc testing after a big change, before a release, or local debugging | On-demand | Trigger manually (see §9.3) |
| **Release ring** | `release: published` | Tag/release pipeline — runs automatically when you cut a release | Per-release | Create a GitHub release or tag |

**PR-gated mode** is intentionally off by default. Offline validation (YAML structure, router governance unit tests) always runs on PR. The live suite only fires when the repo variable is set, so daily pushes don't burn tokens.

**Manual dispatch** is the primary mode during active development. Run it when you want to validate changes against the live cluster without waiting for a PR merge.

**Release ring** fires automatically on `release: published`. When you're down to fewer pushes and cutting releases, every release gets a full regression pass.

### 9.2 Lane A: Merge-Blocking CI Gates

| Workflow | Trigger | What It Checks | Blocking? |
|----------|---------|---------------|-----------|
| `prompt-regression.yml` — Prompt Suite Offline | PR touching `base/planner-ts/src/**`, `tests/prompts/**` | YAML validation + Python harness load for `tests/prompts/test_prompts.yaml` | Yes |
| `prompt-regression.yml` — Prompt Suite Live | PR (when `SYNESIS_VALIDATION_ENABLED=true`), manual dispatch, or release | Live prompt suite via `tests/prompts/run_test_suite.py` | Yes (when triggered) |
| Router governance unit tests | Via `lint.yml` → planner-ts job | `base/planner-ts/tests/router-governance.test.ts` (Vitest) | Yes |
| `rag-retrieval-eval.yml` | Relevant PR (when enabled), manual dispatch, or release | Production planner → NornicDB retrieval against source/text golden cases | Yes (when triggered) |
| `guardrails-tests.yml` | Push/PR touching `base/security/**` | `pytest` in `base/security/tests` | Yes |

### 9.3 Running live tests manually

**From GitHub Actions UI:**

Go to Actions > select workflow > "Run workflow". For `prompt-regression.yml` you can override `categories` (space-separated) and `model`.

**From the CLI (`gh`):**

```bash
# Prompt regression — all default categories
gh workflow run prompt-regression.yml

# Prompt regression — specific categories only
gh workflow run prompt-regression.yml -f categories="grounding adversarial"

# Prompt regression — different model
gh workflow run prompt-regression.yml -f model="synesis-agent" -f categories="grounding"

# Production NornicDB retrieval golden suite
gh workflow run rag-retrieval-eval.yml
```

**Locally (no GitHub required):**

```bash
# Prompt regression suite against local or remote planner
python tests/prompts/run_test_suite.py \
  --api-url http://127.0.0.1:8000 \
  --api-key "$SYNESIS_API_KEY" \
  --category grounding adversarial \
  --verbose

# Dry run — validate YAML and show execution plan without sending requests
python tests/prompts/run_test_suite.py --dry-run

# Run a single prompt by ID
python tests/prompts/run_test_suite.py \
  --api-url http://127.0.0.1:8000 \
  --api-key "$SYNESIS_API_KEY" \
  --ids ground-01

# Save full response outputs for review
python tests/prompts/run_test_suite.py \
  --api-url http://127.0.0.1:8000 \
  --api-key "$SYNESIS_API_KEY" \
  --category grounding \
  --save-outputs
```

### 9.4 GitHub secrets and variables

Canonical list: **[CI_GITHUB_VALIDATION.md](./CI_GITHUB_VALIDATION.md)**.

| Name | Type | Where | Purpose |
|------|------|-------|---------|
| `SYNESIS_VALIDATION_ENABLED` | **Variable** | Repo settings > Variables | Set to `true` to enable workflows that consult it; remove or set `false` to disable |
| `SYNESIS_PLANNER_EVAL_URL` | **Variable** | `validation` environment or repo | Planner API base URL (e.g. `https://api.kybern.dev`) |
| `SYNESIS_RELAY_EVAL_URL` | **Variable** | `validation` environment or repo | Relay OpenAI base URL (e.g. `https://coder.kybern.dev`) |
| `SYNESIS_INTERNAL_SERVICE_TOKEN` | **Secret** | `validation` environment | Internal application token (`synesis-internal-service-auth`) — **RAG / knowledge/search** |
| `SYNESIS_TEST_PAT_TOKEN` | **Secret** | `validation` environment | PAT for user-space planner/Relay `/v1` (prompt regression, probes, Relay live verify) |

The `validation` GitHub **Environment** provides branch protections and reviewer gates. Secrets are scoped to this environment and not visible to other workflows.

**Deprecated:** `SYNESIS_VALIDATION_API_URL` / `SYNESIS_VALIDATION_API_KEY` — use `SYNESIS_PLANNER_EVAL_URL` plus **`SYNESIS_INTERNAL_SERVICE_TOKEN`** (RAG) and **`SYNESIS_TEST_PAT_TOKEN`** (live chat suites).

</details>

### 9.5 Lane B: Testing Labs (Admin-Facing)

Admin UI under **RAG Pipeline > Testing Labs** for customer validation:

- **Create replay runs** from selected trace sets or prompt suite categories
- **Compare baseline vs candidate** model/corpus with per-prompt metrics
- **Score**: citation rate, latency, token count, pass/fail verdicts
- **HITL review queue**: approve/reject individual results
- **Execution**: K8s Jobs in `synesis-validation` namespace, optional Tekton pipeline for governed promotions

### 9.6 Retrieval Golden Management

The source-anchored retrieval suite lives in
`tests/prompts/go_retrieval_eval.yaml`. Run it through the production planner
knowledge-search endpoint. The retired score baseline was removed: it
contained zero queries and could not detect regressions. Add or update golden
cases in review whenever the graph schema, embedding profile, pack contents,
filters, or reranker changes. See [RAG_EVAL_GOLDEN.md](../RAG_EVAL_GOLDEN.md).

### 9.7 Harness Trust KPI Lane (Coder Reliability)

Use this lane to detect and stop quality drift in long-session coding
workflows. This is the canonical operator reference for governor regression
budgets, power-user canaries, scorecards, and rollout hold decisions.

The lane preserves four behavior goals:

- **Helpfulness:** enough read/research behavior before edits, fewer premature completion claims.
- **Efficiency:** fewer repeated-command loops and broad rewrites.
- **Consistency:** stable governor intervention and pass-rate behavior across deploys.
- **Transparency:** scorecard artifacts explain why a lane is proceeding or held.

Primary implementation surfaces:

- Runtime telemetry: `base/relay-ts/src/index.ts`
- Budget logic: `base/relay-ts/src/eval/regression-budget.ts`
- Budget script: `base/relay-ts/scripts/eval-regression-budget.ts`
- Regression scenarios: `base/relay-ts/src/eval/scenarios/governor-regression.ts`
- Power-user canaries: `base/relay-ts/src/eval/scenarios/power-user-canary.ts`
- Scorecard builder: `base/relay-ts/scripts/eval-harness-scorecard.ts`
- Rollback evaluator: `base/relay-ts/scripts/eval-rollback-policy.ts`
- Historical workflow reference in the [coverage table](#coverage-after-the-service-restore)

Budgeted KPIs:

| KPI | Source | Budget behavior |
|-----|--------|-----------------|
| `passRate` | Governor regression scenario results | Fails when candidate drops more than `maxPassRateDrop` |
| `avgScore` | Scenario scoring | Fails when candidate drops more than `maxScoreDrop` |
| `interventionRate` | Governor rule firings | Fails when intervention rate rises more than configured threshold |
| `repeatedCommandAnomalyRate` | Eval turn anomalies | Fails when repeated tool/content loops rise |
| `avgTurnsToResolution` | Scenario turn count | Fails when resolution loops grow too much |
| `readEditRatio` | Tool-call mix in eval turns | Fails when read-before-edit behavior drops too far |
| `wholeWriteRatio` | Tool-call mix in eval turns | Fails when whole-file rewrites rise too much |
| `prematureStopSignalRate` | Governor rules such as completion-without-verification | Fails when premature-stop signals rise |

Minimum rollout sequence:

1. **Observe:** add or review KPI fields in trajectory/eval outputs without blocking.
2. **Baseline:** run against a known-good `SYNESIS_EVAL_BASELINE_JSON` artifact.
3. **Enforce:** fail main/release lanes when trust red-line deltas are exceeded.
4. **Rollback:** hold rollout and revert harness config/prompt deltas after consecutive breaches.

Budget script supports trust KPI thresholds:

```bash
cd base/relay-ts
tsx scripts/eval-regression-budget.ts \
  --candidate eval-governor-regression.json \
  --baseline "$SYNESIS_EVAL_BASELINE_JSON" \
  --max-read-edit-ratio-drop 0.75 \
  --max-whole-write-ratio-increase 0.20 \
  --max-premature-stop-rate-increase 0.15
```

Daily scorecard + rollback policy (canary streak enforcement):

```bash
cd base/relay-ts

# Nightly canary run (non-blocking failures at scenario level, scored separately)
npm run eval:canary

# Build scorecard from eval outputs
npm run eval:scorecard -- \
  --lane nightly \
  --regression eval-governor-regression.json \
  --budget eval-governor-budget.json \
  --canary eval-power-user-canary.json \
  --out-json harness-scorecard-nightly.json \
  --out-md harness-scorecard-nightly.md

# Apply streak-aware rollback policy (hold after N consecutive red-line breaches)
npm run eval:rollback -- \
  --scorecard harness-scorecard-nightly.json \
  --history-in harness-scorecard-history-nightly.json \
  --history-out harness-scorecard-history-nightly.json \
  --decision-out harness-rollback-nightly.json \
  --breach-threshold 2
```

The former `yarn-governor-eval-tiers.yml` workflow used these jobs. Today the commands above run locally.

- `governor-pr-fast`: PR gate for API contract hardening plus governor unit/smoke tests.
- `governor-nightly`: generates canary scorecard + rollback decision in advisory mode (no enforced hold).
- `governor-main`: enforces hold policy when red-line breaches persist for the configured streak threshold.
- `governor-prerelease`: enforces hold policy on release lane before promotion.

The former workflow published these artifacts.

- `eval-governor-regression.json`
- `eval-governor-budget.json`
- `eval-power-user-canary.json`
- `harness-scorecard-*.json`
- `harness-scorecard-*.md`
- `harness-rollback-*.json`
- `harness-scorecard-history-*.json`

---

## 10. Relay-TS Live Verification (Reducers)

```bash
cd base/relay-ts

# Live environment variables: SYNESIS_RELAY_EVAL_URL + SYNESIS_TEST_PAT_TOKEN (see CI_GITHUB_VALIDATION.md)
SYNESIS_RELAY_EVAL_URL=https://coder.kybern.dev SYNESIS_TEST_PAT_TOKEN=syn-… npm run verify:live

# Full mode (adds Claude API path)
SYNESIS_RELAY_EVAL_URL=https://… npm run verify:live:full

# A-B reducer savings comparison
SYNESIS_RELAY_EVAL_URL=https://… npm run verify:ab
```

Scenarios send deterministic tool-result payloads for each reducer family (`pytest`, `tsc`, `lint`, `git`, `search`) and assert telemetry counter movement. Reports emit structured JSON for archival. Fixtures live under `base/relay-ts/tests/fixtures/reducers/` and `base/relay-ts/tests/fixtures/live/`.

Add new reducer families through:

```bash
cd base/relay-ts
npm run scaffold:reducer -- <family-name>
```

Then update fixtures, unit tests, `scripts/live-verify.ts`, and `scripts/ab-reducer-compare.ts`.

---

## 11. Changelog

| Date | Change |
|------|--------|
| 2026-03-23 | Initial inventory: CI vs manual, planner/Relay/probe, OpenAI reference pointers. |
| 2026-03-23 | §4: Planner vs Relay OpenAI surface — implemented vs not implemented, test backlog. |
| 2026-03-24 | §8: Validation ring (CI-to-cluster security). §9: H2 quality regression workflows + Testing Labs. |
| 2026-03-24 | §9: Three-mode activation (PR-gated, dispatch, release). Local/CLI usage. Secrets reference. |
| 2026-03-25 | §10: Relay-TS live verification suite — reducer smoke tests, telemetry assertions, A-B comparison. |
| 2026-04-24 | Added trust-hardening references and §9.7 Harness Trust KPI lane (observe → baseline → enforce → rollback). |
| 2026-04-24 | Expanded §9.7 with trust budget threshold flags and main/release lane enforcement notes. |
| 2026-04-24 | Added scorecard + rollback CLI flow (power-user canaries, streak-aware hold policy, and history artifacts). |
| 2026-04-24 | Documented CI lane behavior and published scorecard/rollback artifacts for nightly/main/release governance tiers. |
