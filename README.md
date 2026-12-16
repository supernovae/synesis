# Synesis

**A conversational planning engine and a portable knowledge system for AI you can run and inspect.**

Synesis starts from a practical problem: a request can be clear enough to answer and still leave a decision that changes the entire design. The planner breaks the work into goals, constraints, dependencies, and open decisions. When a missing answer matters, it can ask one focused round of up to three questions. A good question can uncover a choice the person hasn't made yet, as well as recover a fact they already know.

The plan gives the rest of the system a common frame. A resourceful planner can resolve tradeoffs, a retrieval step can find evidence for the task, and a less expensive writer can work from that plan. These roles can use the same model or different ones. The point of routing is to spend the stronger model where its judgment matters, not to repeat that work on every draft. Whether it saves money or improves the result is something to measure.

[Run it locally](docs/CONVERSATIONAL_RECOVERY.md) · [Enriched SynPacks](docs/SYNPACKS.md) · [Portable source tools](local/source-tools/packages/synesis-mcp/README.md) · [Evaluate a conversation](evals/conversational-recovery/README.md)

## Two parts, one workflow

| Part | What it does |
| --- | --- |
| **Conversational engine** | The [Planner](docs/chat/WORKFLOW_PLANNER.MD) extracts task frames, asks about consequential ambiguity, plans under the resulting constraints, gathers evidence, and routes writing or review. The original [Yarn runtime](base/yarn-ts/README.md) remains available for coding clients. It handles provider routing, context budgets, and session state. |
| **Enriched SynPacks** | [SynPack v2](docs/SYNPACKS.md) packages versioned sources, vectors, typed graph relationships, and source-linked cards about concepts, constraints, examples, and related interfaces. The graph and vectors help the system find relevant material beyond an exact keyword match. The cards help the model navigate the sources; the sources are still what you verify against. This path uses the original indexer, a graph store, and an embedder. |
| **Portable source packs** | The newer [local CLI and read-only MCP reader](local/source-tools/packages/synesis-mcp/README.md) provide exact-version, cited lexical retrieval with SQLite and no graph service. The Planner can use this as a lightweight evidence path. It is a separate archive format and a useful baseline for measuring what enriched packs add. |

A confirmed constraint should shape what the planner considers, not just decorate the final prompt. A plan also needs to preserve what is still open. If a team hasn't chosen a data boundary, a plausible architecture doesn't make that choice for them. The paired trial scores whether the final artifact retains the actual constraint, not how fluent the question or answer sounds.

For the portable path, see the [archive contract](local/source-tools/docs/SOURCE_PACKS.md) and [source-tool trial](local/source-tools/docs/TRIAL.md).

## Start small

For one operator, start with the [native Node quick start](docs/CONVERSATIONAL_RECOVERY.md). It runs on loopback and needs no Docker, Podman, or Kubernetes. Bring an OpenAI-compatible model endpoint for live conversation. Add a local pack for cited lexical retrieval, or configure the graph store and embedder for the enriched path.

For a stack with more services, see the [Docker/Podman Compose profiles](docs/LOCAL_COMPOSE.md). For a shared deployment, see [Helm](docs/HELM_INSTALL.md), [identity and security](docs/SECURITY.md), and the [client integration guide](docs/clients/CLIENTS.md). Self-hosting the Planner alone does not make a setup offline: model endpoints and enabled external tools still determine where data goes. Don't expose the single-user launcher as a shared service.

## What we can verify today

- **Verified on this branch:** native Planner startup, cited lookup from an exact portable pack version, and targeted clarification, routing, and pack tests.
- **Preserved, pending a live check:** the original enriched graph/vector path and multi-model routing. The local smoke tests don't establish a live cross-model handoff, stronger answers, lower cost, or a reduced need for fine-tuning.
- **How to test the idea:** use the [paired architecture trial](evals/conversational-recovery/README.md). Hold the model and source revision fixed. Compare a one-shot answer with a short clarification loop and with the missing fact supplied up front. Count unnecessary questions, check which constraints survived in the final design, and measure cost per usable result. Then compare lexical, source-only graph/vector, and enriched retrieval on the same task.

## More documentation

- [Docs index](docs/README.md), [design hypotheses](docs/DESIGN_THEORY.md), and [project fit](docs/COMPARISON.md)
- [Model compatibility](docs/model-compatibility.md), [MCP setup](docs/clients/MCP_QUICKSTART.md), and [observability](docs/OBSERVABILITY.md)
- [Contribution guide](CONTRIBUTING.md) and [testing guide](docs/development/TESTING.md). For changes in behavior, include a reproducible case and distinguish what was measured from what you hope will improve.

[Apache License 2.0](LICENSE).
