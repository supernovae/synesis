# Constraint Governance

## Purpose

Define how Synesis Coder/Relay uses constraints to improve reliability and precision without reducing developer flexibility.

## Operating Posture

- Constraints are **guiding defaults**.
- Constraints become **hard checks** only for safety, compliance, and runtime integrity.
- Deterministic components must support abstention when confidence is insufficient.
- Local team conventions remain valid and are layered on top of platform governance.

## Capability Maturity Ladder

1. **Base Mode:** minimal policy, model-first reasoning.
2. **Guided Mode:** ambiguity framing and structured evidence.
3. **Governed Mode:** constitutions, org policy, stronger verification.
4. **Assured Mode:** strict controls for high-risk environments.

## Ambiguity Governance Contract

- **Known:** evidence-backed facts (compiler, linter, tests, runtime errors, policy metadata).
- **Unknown:** unresolved facts requiring retrieval or additional checks.
- **Know Better:** concrete actions that convert unknowns into knowns.

Required runtime behavior:

- Route high-confidence knowns to deterministic or constrained response paths.
- Route weak evidence to model inference with explicit uncertainty framing.
- Record transitions: `known -> unknown -> know_better -> resolved`.

## Governance Precedence

1. Safety/compliance hard constraints
2. **Filesystem sandbox** — project-root boundary, cross-project config isolation, system path blocking. See [`RELAY_PATH_SANDBOX.md`](RELAY_PATH_SANDBOX.md).
3. **Proportionality governance** — detects when agent changes exceed user intent scope; nudges, guides, or pauses before disproportionate actions (e.g., deleting features instead of fixing them). See [`RELAY_PROPORTIONALITY_GOVERNANCE.md`](RELAY_PROPORTIONALITY_GOVERNANCE.md).
4. Active org/tenant constitutions
5. Team/project constitutions
6. Local tool rules (`AGENTS.md`, tool-local config, prompt guidance)
7. Session-specific user preferences

## Why Top-Down Plus Bottom-Up

- Top-down governance provides consistency, traceability, and cross-client reliability.
- Bottom-up rules provide local productivity and context specialization.
- Combined approach avoids both rule sprawl and over-centralized rigidity.
