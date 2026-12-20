# Synesis documentation

## Start here

| I want to… | Guide |
| --- | --- |
| See a citation from a real file | [Build and search the example pack](../README.md#quick-start) |
| Start the Planner and configure chat | [Local setup, model roles, and authorization](CONVERSATIONAL_RECOVERY.md) |
| Choose a retrieval backend | [Portable source packs](../local/source-tools/docs/SOURCE_PACKS.md) · [Enriched SynPacks v2](SYNPACKS.md) |
| Connect a local MCP client | [Read-only reader](../local/source-tools/packages/synesis-mcp/README.md) |
| Measure the effect of asking a question | [Paired conversation trial](../evals/conversational-recovery/README.md) |
| Check what runs on a pull request | [Current CI and coverage gaps](development/TESTING.md#1-continuous-integration-github-actions) |

## How to read this repo

[Synesis Relay](../packages/synesis-upper-harness/README.md) provides shared context, budget and safety decisions for Chat and Coder. Each runs independently.

| Area | Canonical product name | Code (engineering) | Doc hub |
|------|------------------------|-------------------|---------|
| **Chat** | Knowledge and conversational assistant (Open WebUI, OpenAI-compatible chat clients) | `base/planner-ts/` | [`docs/chat/README.md`](chat/README.md) |
| **Coder** | IDE and agent coding runtime (Claude Code, Cursor, ACP bridges, etc.) | `base/relay-ts/` | [`docs/coder/README.md`](coder/README.md) |
| **Platform** | RAG, gateway, models, security, shared infrastructure | Many `base/*` services | This directory (top-level `*.md`) |
| **User / clients** | “How do I connect my tool?” | — | [`docs/user/README.md`](user/README.md) and [`docs/clients/CLIENTS.md`](clients/CLIENTS.md) |
| **Engineering** | CI, local workflows, parity trackers, deep audits | — | [`docs/development/README.md`](development/README.md) |
| **Admin** | Operator UI and bootstrap | `base/admin/` | [`docs/admin/`](admin/) |

**Naming:** In user-facing docs, prefer **chat** and **coder** over internal service names. Reserve **planner-ts** / **relay-ts** for implementation and development docs.

## Quick links

- **Multi-service deployments:** [README](../README.md) (repository overview) → [Local Compose](LOCAL_COMPOSE.md) or [Helm install](HELM_INSTALL.md).
- **Chat pipeline:** [Workflow](chat/WORKFLOW_PLANNER.MD) · [Open WebUI](chat/OPENWEBUI.md) · [OpenAI compatibility](chat/PLANNER_OPENAI_COMPATIBILITY.md).
- **Coder runtime:** [`base/relay-ts/README.md`](../base/relay-ts/README.md) · [Coder doc index](coder/README.md).
- **Connect a client:** [Client overview](clients/CLIENTS.md) · [Claude Code → coder](clients/CLAUDECODE.md).
- **Develop & test:** [Development index](development/README.md).
- **Coder eval gates:** [Harness trust KPI lane](development/TESTING.md#97-harness-trust-kpi-lane-coder-reliability).
- **Security posture:** [Security controls](SECURITY.md) · [Security todo tracker](security_todo.md).
- **Model behavior:** [Model compatibility guide](model-compatibility.md) · [Architecture controls](model-architecture-awareness.md).
- **Harness compatibility:** [Client contracts and limitations](clients/HARNESS_COMPATIBILITY.md).
- **Latest platform audit:** [August 2026 architecture and research review](PLATFORM_AUDIT_2026_08.md).
- **Project positioning:** [Comparison notes](COMPARISON.md).

## Admin-only

Kubernetes / Keycloak / registry details: [`docs/admin/`](admin/) (e.g. [Keycloak bootstrap](admin/KEYCLOAK_BOOTSTRAP.md)).

## Research & long-form design

Product-facing reading paths: **chat/** and **coder/** hubs above. Current engineering checks and validation commands live under **[development/](development/README.md)**.

## Documentation scope

Setup guides describe prerequisites and configuration. Runtime references describe
implemented behavior; design documents describe goals and hypotheses. Dated
audits and benchmark notes are snapshots, not support commitments. A passing
contract test does not certify every client/model release, and performance claims
need a named workload, configuration, and measurement. Prefer the current
compatibility references above when older notes describe retired behavior.
