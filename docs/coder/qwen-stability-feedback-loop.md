# Qwen Stability Feedback Loop

This document describes an operator workflow for evaluating coding-agent behavior and exporting candidate training data. Training and model promotion are separate operator-managed steps, not an automatic quality guarantee.

Current model shims are described in the [model compatibility guide](../model-compatibility.md). Successful reads, research, and plan maintenance are not failure evidence. Governor events are review signals: an intervention alone does not prove a bad response, and generated recovery guidance is not automatically a gold answer. Review these labels before training.

## Governance Profiles

Relay now supports explicit governance profiles via `SYNESIS_RELAY_GOVERNANCE_PROFILE`:

- `safety_strict`
  - Prioritizes runaway safety over behavior policing.
  - Allows more retries before loop-based pause interventions.
- `balanced_completion` (default)
  - Default profile combining soft steering and safety protections; validate its intervention rate on your workload.
- `strict_control`
  - Aggressive loop policing for debugging / forensic runs.

Related controls are still enforced independently:
- token ceilings
- context admission hard limits
- tool-call runaway limits
- rate limiting and circuit breaker controls

## Evaluation and training workflow

```mermaid
flowchart TD
  ingest[CollectTracesPromptsRuns] --> normalize[NormalizeTrajectorySchema]
  normalize --> label[AutoLabelAndHumanReview]
  label --> replay[ReplayInTestingLabs]
  replay --> evals[RunStabilitySuites]
  evals --> regressions[DetectRegressions]
  regressions --> gate{PromotionGatePass}
  gate -->|yes| promote[PromoteModelOrProfile]
  gate -->|no| curate[CurateHardCases]
  curate --> synthetic[SyntheticTrajectoryExpansion]
  synthetic --> export[ExportTrainDataset]
  export --> train[TrainLoRAInQwen3Project]
  train --> replay
```

## Trajectory Data Contract

Use one canonical schema for all exported training rows:

- `task_id`, `session_id`, `model_id`, `runtime_profile`
- `user_intent`
- `trajectory_steps[]`
- `outcome`
- `failure_tags[]`
- `strength_tags[]`
- `quality_signals`
- `gold_next_step`
- `governor` (from `request_trajectory_v1` event)
- `training_signals` (from `request_trajectory_v1` event)

This same schema is used for:
- SFT/LoRA samples
- preference pair derivations
- eval replay comparisons

### Governor-Derived Training Signals

The execution governor produces per-request signals that feed directly into the trajectory:

| Signal | Source | Training Use |
|--------|--------|-------------|
| `governor_intervened` | `training_signals.governor_intervened` | Flag trajectory for review before SFT/DPO labeling |
| `governor_rules` | `training_signals.governor_rules` | Populate `failure_tags[]` with specific failure classes (e.g. `verification_stall_no_edit`) |
| `no_edit_evidence` | `training_signals.no_edit_evidence` | Review signal; no edits may be appropriate for the task |
| `trailing_verification_stall` | `training_signals.trailing_verification_stall` | Review signal; assess whether repeated verification was needed |
| `governor_pause_count` | Session metadata | Candidate metric; interpret alongside task success and false interventions |

See [GOVERNOR_HARNESS.md](./GOVERNOR_HARNESS.md) for the full telemetry schema and query examples.

## Admin and API Workflow

Primary APIs:
- `GET /api/v1/feedback-loop/overview`
- `POST /api/v1/feedback-loop/runs`
- `POST /api/v1/feedback-loop/runs/{run_id}/pipeline`
- `POST /api/v1/feedback-loop/runs/{run_id}/auto-label`
- `POST /api/v1/feedback-loop/runs/{run_id}/critic-score`
- `GET /api/v1/feedback-loop/runs/{run_id}/preferences`
- `GET /api/v1/feedback-loop/runs/{run_id}/dataset?format=jsonl&dataset_type=trajectory|dpo|rlaif`

Admin UI:
- `RAG -> Feedback Loop`

## CLI Workflow (Operator Convenience)

Use `scripts/feedback-loop-runner.py` to avoid manual API chaining:

- `python scripts/feedback-loop-runner.py collect --name "qwen nightly"`
- `python scripts/feedback-loop-runner.py pipeline --run-id <run_id> --suite stability_compile_fix_recovery --suite stability_resume_continuity`
- `python scripts/feedback-loop-runner.py critic-score --run-id <run_id>`
- `python scripts/feedback-loop-runner.py export --run-id <run_id> --dataset-type dpo --format jsonl --out artifacts/dpo.jsonl`
- `python scripts/feedback-loop-runner.py export --run-id <run_id> --dataset-type rlaif --format jsonl --out artifacts/rlaif.jsonl`
- `python scripts/feedback-loop-runner.py run --name "qwen nightly" --dataset-type dpo --out artifacts/nightly_dpo.jsonl`

## DPO / RLAIF Foundation

The closed-loop system now provides training-ready foundations without full RLHF rollout:

- **Critic scoring** (auto or post-run) writes rubric + `reward_score` + `confidence` per result
- **DPO preferences** provide `prompt`, `chosen`, `rejected` pairs from baseline/candidate outcomes
- **RLAIF exports** provide reward-annotated rows (`prompt`, `response`, `reward_score`, rubric, labels)

This supports:
- preference optimization (DPO/IPO variants)
- reward-conditioned supervised workflows (RLAIF-style)
- later extension to full RLHF if required

## Standard Tooling Reuse

Avoid rebuilding generic MLOps components:

- Experiment tracking: MLflow or Weights & Biases
- Dataset versioning: DVC or lakeFS
- Metrics and events: OpenTelemetry-compatible streams
- Artifact store: keep JSONL export stable for downstream fine-tuning pipelines

Synesis-specific value:
- coding-agent loop taxonomy
- governance-aware labels
- regression rules tied to real coding UX
- promotion gates tied to completion/safety KPIs

## Promotion Gates (Model Tiering)

Keep `qwen3-coder-next` in low/mid tier only if all gates pass:

1. completion rate non-regressing vs baseline
2. invalid tool arg rate decreased
3. loop intervention and hard-stop rates non-increasing
4. tokens-per-success non-regressing
5. no severe regression class (verdict degradation, >2x latency/token)

If a gate fails:
- keep candidate unpromoted
- add failure slices to the dataset
- retrain/tune and replay the same suites before reattempting promotion

## Eval Gym as Data Source

The [Eval Gym](EVAL_GYM.md) is a primary data source for this
feedback loop. It produces training data in three formats that
feed directly into the pipeline:

**SFT examples** — complete conversations labeled positive (efficient
completion) or negative (waffling, loops, stalls). Generated from
scenario runs with `--export sft`.

**DPO preference pairs** — when the governor intervenes, the model's
actual output is the rejected response and the recovery guidance
becomes the chosen response. Generated with `--export dpo`.

**RLAIF reward examples** — each turn gets a reward score from 1.0
(clean) to -1.0 (severe anomalies + governor pause). Generated
with `--export rlaif`.

These formats are compatible with the existing feedback loop export
via the `eval_gym` dataset type:

```bash
python scripts/feedback-loop-runner.py export \
  --run-id latest --dataset_type eval_gym --format jsonl --out eval-data.jsonl
```

Or directly from the eval gym CLI:

```bash
npx tsx scripts/eval-gym.ts --all --export sft --out training-sft.jsonl
npx tsx scripts/eval-gym.ts --all --export dpo --out training-dpo.jsonl
```

The eval gym also feeds the live observer data (from production
sessions) into `yarn_session_events` as `eval_transcript_v1` and
`live_eval_v1` events, which can be queried and exported through
the same feedback loop endpoints.
