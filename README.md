# Synesis

**A self-hosted AI planner that asks what matters before it writes and cites the sources behind its answers.**

[![Lint](https://github.com/supernovae/synesis/actions/workflows/lint.yml/badge.svg?branch=main)](https://github.com/supernovae/synesis/actions/workflows/lint.yml)
[![Knowledge checks](https://github.com/supernovae/synesis/actions/workflows/knowledge.yml/badge.svg?branch=main)](https://github.com/supernovae/synesis/actions/workflows/knowledge.yml)
[![Security scan](https://github.com/supernovae/synesis/actions/workflows/security.yml/badge.svg?branch=main)](https://github.com/supernovae/synesis/actions/workflows/security.yml)
[![License Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-2563eb.svg)](LICENSE)

[Quick start](#quick-start) · [Run the Planner](docs/CONVERSATIONAL_RECOVERY.md) · [Documentation](docs/README.md) · [Contributing](CONTRIBUTING.md)

## What would change the answer?

> **You** — Design a public image upload service. Scan every upload, keep originals for 30 days, and give auditors a record of every scan. Use our approved platform.
>
> **Planner** — Which cloud and region are approved?
>
> **You** — AWS only, in eu-west-1.

That one answer changes the storage, scanning, and audit design. A useful plan now has to keep all three in the approved region **and** preserve the 30-day retention rule. If the request already named the cloud and region, the Planner should skip the question.

This example comes from the [paired architecture trial](evals/conversational-recovery/README.md). The trial checks which constraints survive in the final design and counts unnecessary questions.

## How it works

[**Synesis Relay**](packages/synesis-upper-harness/README.md) shares context and safety logic across two runtimes. **Chat** can ask what would change the answer. **Coder** works inside your IDE or agent, using available project context and versioned evidence to avoid unnecessary interruptions. Both keep their existing OpenAI-compatible APIs.

### Chat workflow

1. **Plan.** The [Planner](docs/chat/WORKFLOW_PLANNER.MD) identifies goals, constraints, dependencies, and open decisions. It can ask one round of up to three questions when the answers would change the plan.
2. **Find evidence.** Search a specific source revision locally or follow relationships across enriched knowledge packs. Citations let you check the original text.
3. **Write and review.** Use one model throughout or route planning, writing, and critique to different models. Compare quality and cost on the same tasks before choosing a routing strategy.

## Quick start

Try a cited lookup with the included example. You need Git, a POSIX shell, Node.js (24.15+ in the 24.x series or 26.x), and npm 12.2.3. The reader uses Node’s built-in SQLite and runs without a model key or database server.

```sh
git clone https://github.com/supernovae/synesis.git
cd synesis
work="$(mktemp -d)"
cd local/source-tools
npm ci --ignore-scripts --workspace=@synesis/mcp --include-workspace-root=false
npm run build
npm run synesis -- build examples/source-pack/pack.json --root examples/source-pack --output "$work/example.synpack"
npm run synesis -- import "$work/example.synpack" --library "$work/library"
npm run synesis -- search readPinnedSource --library "$work/library" --pack synesis-example --version 1.0
cd ../..
```

Look for `synpack:synesis-example@1.0/guide.md#L1` in the result. Compare the excerpt with [the original guide](local/source-tools/examples/source-pack/guide.md#L1). The citation identifies the pack, version, file, and starting line.

**Next** — [Start the Planner and attach this library](docs/CONVERSATIONAL_RECOVERY.md) or [use the read-only MCP tools](local/source-tools/packages/synesis-mcp/README.md).

## Choose a knowledge source

| | Portable source packs | Enriched SynPacks v2 |
| --- | --- | --- |
| Best for | Looking up a symbol, policy, or passage in a pinned revision | Exploring related concepts, dependencies, and examples across sources |
| Retrieval | SQLite full-text search and exact source reads | Vector similarity, typed graph edges, and source-linked PackCards |
| Requires | Local CLI or MCP reader | Indexer, NornicDB, and an embedder |
| Reference | [Portable archive format](local/source-tools/docs/SOURCE_PACKS.md) · [Trial](local/source-tools/docs/TRIAL.md) | [SynPack format](docs/SYNPACKS.md) · [Enrichment](docs/INGESTION_ENRICHMENT.md) |

Each format has its own importer. Keep the source revision fixed when comparing retrieval results.

## Explore Synesis

| Goal | Start here |
| --- | --- |
| Run a conversation | [Local setup and authorization](docs/CONVERSATIONAL_RECOVERY.md) · [Model compatibility](docs/model-compatibility.md) |
| Connect an IDE or coding agent | [Relay Coder](base/relay-ts/README.md) · [Client guides](docs/clients/CLIENTS.md) |
| Run a shared stack | [Compose](docs/LOCAL_COMPOSE.md) · [Helm](docs/HELM_INSTALL.md) · [Security](docs/SECURITY.md) · [Observability](docs/OBSERVABILITY.md) |
| Evaluate or contribute | [Design hypotheses](docs/DESIGN_THEORY.md) · [Testing and CI coverage](docs/development/TESTING.md) · [Contribution guide](CONTRIBUTING.md) |

**Project status** — Experimental. You can reproduce local Planner startup and cited retrieval with the [local guide](docs/CONVERSATIONAL_RECOVERY.md). Live graph retrieval, cross-model handoffs, and their effects on quality and cost still need end-to-end evaluation. Model endpoints and enabled tools determine where data goes.

[Apache License 2.0](LICENSE) · [Report a vulnerability privately](.github/SECURITY.md)
