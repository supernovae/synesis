# Synesis Relay

Relay is the shared code that helps a client and a model work with incomplete information. The client keeps its normal request format and controls the tools it offers. Both arms import `@synesis/upper-harness` in process. There is no additional proxy or model call to select an arm.

| | [Chat](../../docs/chat/README.md) | [Coder](../../docs/coder/README.md) |
| --- | --- | --- |
| Caller | A person using a chat client | An IDE or coding agent |
| Runtime | [Planner](../../base/planner-ts/) | [Relay Coder](../../base/relay-ts/) |
| Missing information | Ask when the answer changes the plan | Prefer available project evidence and reversible assumptions |
| Example | Ask which region is approved for data storage | Check deployment values for the region. Ask before a consequential change if they conflict. |

## What belongs here

Share evidence-independent decisions such as detecting an explicit list of unknowns, model capabilities, budgets and tool safety. Keep each arm's retrieval clients, protocol adapters, execution permissions and response lifecycle in its runtime. The [uncertainty detector](src/uncertainty.ts) recognizes user-declared gaps. Chat can turn them into questions. Coder uses the signal on broad requests without copying the list into a system message. It does not run the Chat ambiguity model.

## How Coder handles evidence

For a TypeScript error in a repository pinned to an older compiler, the installed version and tests matter more than an example for the latest release.

1. Use the request and available workspace context. Ordinary edits need no extra plan, tool call or clarification round.
2. With [prefetch enabled](../../base/relay-ts/src/evidence/prepare.ts), look up a recognized diagnostic in the authorized corpus. With pattern recall enabled, try a composition example when no diagnostic matched. Both protocols forward the caller's scope. A miss or timeout leaves the normal model path available.
3. Keep the excerpts short. Preserve SynPack identifiers and versions when supplied. Count repeated excerpts once and flag freshness warnings. Treat retrieved text as data. It cannot grant permissions or override project instructions.
4. Where tools are available, check a consequential conflict against local code or tests. Ask only when the remaining choice matters. Explicit plan mode and tool safety policies still apply.

Search, pattern recall and web research are separate operator choices. Enabling evidence prefetch does not enable web search. See [SynPacks](../../docs/SYNPACKS.md), [web search](../../docs/WEB_SEARCH.md) and [client setup](../../docs/clients/CLIENTS.md).

## Next experiments

- Compare an exact dependency match, an older SynPack, conflicting corpus guidance and no match on the same task. Test small and large models separately.
- Try targeted research only for an unresolved, version-sensitive fact when policy allows it. Keep private source and identifiers out of external queries. Preserve provenance and a single latency budget.
- Measure passing project tests, unsupported claims, unnecessary questions, tool calls, time to first token and cost against the unchanged client request. Include a simple edit that should receive no additional guidance.

## Compatibility

Coder's workspace moved from `base/yarn-ts` to `base/relay-ts`. Rebuild the shared Node workspace image before the service image. Update absolute ACP script paths. Both `synesis-relay-acp` and `synesis-yarn-acp` launch the same bridge. Runtime and ACP settings accept `SYNESIS_RELAY_*` first and fall back to `SYNESIS_YARN_*`. Admin links use `/relay` and existing `/yarn` bookmarks still work.

Existing API hosts, model IDs, PAT scopes, storage keys, telemetry labels, internal Admin routes, Kubernetes identities, image repository and Compose service name stay compatible. Service discovery at Coder's `/v1` reports `synesis-relay` and health responses report `relay-ts`. Update monitors that compare the literal service field.
