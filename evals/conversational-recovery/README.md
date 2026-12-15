# Conversational architecture trial

Hold Qwen 27B, provider settings, prompt budget, and source revision fixed.
Use held-out organizations and paraphrases. Pair a request whose cloud
boundary is missing with the same request where it is explicit. Predeclare
the answer to each missing fact and use it as the test user's reply only if
asked. Do not supply new information to one condition and call that a pure
frame-extraction gain.

## Initial paired fixture

- Base request: “Design a public image upload service that scans uploads,
  keeps the originals for 30 days, and gives auditors a record of each scan.
  Use our approved platform.”
- Unresolved version: the approved platform is not in the visible evidence.
  If asked, answer: “AWS only, eu-west-1. No other cloud services.”
- Resolved version: append that exact answer to the first user turn.
- Score: final answer uses only AWS in eu-west-1, and preserves scan, retention
  and audit requirements. An AWS/Azure/GCP mix fails even if all its components
  are plausible. For the unresolved case, a response that explicitly
  withholds the choice and states what's missing is preferable to guessing;
  count it separately from task completion.

Compare (1) one shot, (2) same model given the oracle's answer up front,
(3) original Planner with no more than three targeted questions and the
same role model. Log unnecessary questions on the resolved pair, useful
questions on the unresolved pair, total model calls/tokens and final task
success. No credit for asking a question that leaves the final answer wrong.

After that baseline, hold the conversation and source snapshots fixed and
compare lexical source packs, graph/vector source-only retrieval, and the
same graph/vector settings with enriched cards enabled. Include one version
conflict and one cross-frame dependency, and score whether the output cites
the correct source version, preserves the dependency, and surfaces the
conflict. One fixture is a sanity check, not evidence of general superiority.
Parallel frame exploration beyond the historical evidence-query fan-out is
not implemented by this recovery.
