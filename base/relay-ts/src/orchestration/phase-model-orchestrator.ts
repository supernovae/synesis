import { normalizeOpenAICompatTierModelId } from "../providers/admin-tier-registry.js";

export type WorkflowPhase = "explore" | "planning" | "implementation" | "validation";
export type EffortTier = "synesis-pulse" | "synesis-core" | "synesis-horizon";
export type DecisionPath = "deterministic" | "constrained" | "inference_first" | "abstain";

export interface EvidenceSignals {
  recallConfidence?: number;
  recallRouting?: "bypass" | "enrich" | "passthrough";
  evidenceConfidence?: number;
  evidenceAuthoritative?: boolean;
  verificationRound?: number;
  verificationStalled?: boolean;
  verificationFindingsDelta?: number;
  consecutiveFailedVerifications?: number;
}

export interface OrchestratorContext {
  requestedModel: string;
  modelSelectionMode?: "respect_explicit" | "preference" | "lock";
  latestUserText: string;
  workingPhase?: WorkflowPhase;
  /** When false, planning phase uses keyword-based horizon only (legacy). Default: treat as true (all planning → horizon in inference path). */
  planningUseHorizon?: boolean;
  riskProfile?: "low" | "standard" | "high";
  evidence?: EvidenceSignals;
  decisionMatrixEnabled?: boolean;
}

export interface DecisionMatrixThresholds {
  deterministicPathThreshold: number;
  constrainedPathThreshold: number;
  abstainEvidenceFloor: number;
  escalationFailedVerifLimit: number;
}

export const DEFAULT_THRESHOLDS: DecisionMatrixThresholds = {
  deterministicPathThreshold: 0.85,
  constrainedPathThreshold: 0.5,
  abstainEvidenceFloor: 0.2,
  escalationFailedVerifLimit: 2,
};

export interface OrchestratorDecision {
  selectedModel: string;
  phase: WorkflowPhase;
  tier: EffortTier;
  decisionPath: DecisionPath;
  maxOutputTokens: number;
  reasons: string[];
  escalated: boolean;
  escalationReason?: string;
  uncertaintyFraming?: string;
}

export interface PhaseBreakdown {
  explore: number;
  planning: number;
  implementation: number;
  validation: number;
}

export interface OrchestratorStats {
  decisions: number;
  pulseCount: number;
  coreCount: number;
  horizonCount: number;
  deterministicCount: number;
  constrainedCount: number;
  inferenceFirstCount: number;
  abstainCount: number;
  escalationCount: number;
  deescalationCount: number;
  byPhase: PhaseBreakdown;
}

const TIER_ORDER: Record<EffortTier, number> = {
  "synesis-pulse": 0,
  "synesis-core": 1,
  "synesis-horizon": 2,
};

const SYNESIS_TIER_IDS = new Set<EffortTier>(["synesis-pulse", "synesis-core", "synesis-horizon"]);

export type ResolvedExplicitTierReason =
  | "synesis_exact"
  | "env_map"
  | "family_or_alias"
  | "public_offering";

export interface ResolvedExplicitTier {
  tier: EffortTier;
  reason: ResolvedExplicitTierReason;
}

/** Only aliases not covered by `normalizeOpenAICompatTierModelId` + `SYNESIS_TIER_IDS` (orchestrator tiers). */
const SHORT_TIER_ALIASES: Record<string, EffortTier> = {
  compaction: "synesis-compaction" as EffortTier,
};

/**
 * Map client `model` strings (Claude Code wire ids, custom labels, or synesis tier ids)
 * to an explicit Synesis tier when the user intends a fixed cost/capability band.
 *
 * Precedence:
 * 1. Exact `synesis-pulse` | `synesis-core` | `synesis-horizon`
 * 1b. Short aliases / path suffixes via `normalizeOpenAICompatTierModelId` (e.g. `core`, `vendor/core`, `coder-core`)
 * 1c. `compaction` → compaction tier (orchestrator extension)
 * 2. Substring keys from `extraMap` (SYNESIS_RELAY_CLAUDE_TIER_MAP), longest key first
 * 3. Built-in Claude family substrings: opus → horizon, sonnet → core, haiku → pulse
 * 4. Word-boundary aliases: tiny/small → pulse, medium/balanced → core, large → horizon
 */
export function resolveExplicitTierFromRequestedModel(
  requestedModel: string,
  extraMap: Record<string, EffortTier> = {},
): ResolvedExplicitTier | null {
  const raw = (requestedModel ?? "").trim();
  if (!raw) return null;

  const normalizedCanon = normalizeOpenAICompatTierModelId(raw);
  if (SYNESIS_TIER_IDS.has(normalizedCanon as EffortTier)) {
    return { tier: normalizedCanon as EffortTier, reason: "synesis_exact" };
  }

  const m = raw.toLowerCase();

  const shortAlias = SHORT_TIER_ALIASES[m];
  if (shortAlias) {
    return { tier: shortAlias, reason: "synesis_exact" };
  }

  const entries = Object.entries(extraMap).filter(([k, v]) => k.trim() && SYNESIS_TIER_IDS.has(v));
  entries.sort((a, b) => b[0].length - a[0].length);
  for (const [needle, tier] of entries) {
    const n = needle.toLowerCase();
    if (m.includes(n)) {
      return { tier, reason: "env_map" };
    }
  }

  if (m.includes("opus")) {
    return { tier: "synesis-horizon", reason: "family_or_alias" };
  }
  if (m.includes("sonnet")) {
    return { tier: "synesis-core", reason: "family_or_alias" };
  }
  if (m.includes("haiku")) {
    return { tier: "synesis-pulse", reason: "family_or_alias" };
  }

  if (/\b(tiny|small)\b/.test(m)) {
    return { tier: "synesis-pulse", reason: "family_or_alias" };
  }
  if (/\b(medium|balanced)\b/.test(m)) {
    return { tier: "synesis-core", reason: "family_or_alias" };
  }
  if (/\blarge\b/.test(m)) {
    return { tier: "synesis-horizon", reason: "family_or_alias" };
  }

  return null;
}

function detectPhase(text: string, fallback: WorkflowPhase = "implementation"): WorkflowPhase {
  const t = text.toLowerCase();
  if (/\b(explore|discover|research|investigate|understand)\b/.test(t)) return "explore";
  if (/\b(plan|design|roadmap|architecture)\b/.test(t)) return "planning";
  if (/\b(test|validate|verify|check|lint|typecheck)\b/.test(t)) return "validation";
  return fallback;
}

function tierOutput(tier: EffortTier, phase: WorkflowPhase): number {
  if (phase === "explore") return 8192;
  if (tier === "synesis-pulse") return 4096;
  if (tier === "synesis-core") return 8192;
  return 8192;
}

function buildUncertaintyFraming(evidence: EvidenceSignals, riskProfile: string): string {
  const lines: string[] = [
    "<synesis_uncertainty_framing>",
    "The system has insufficient evidence to produce a high-confidence answer for this request.",
    "",
  ];

  const missing: string[] = [];
  if ((evidence.evidenceConfidence ?? 0) < 0.2) missing.push("domain-specific evidence from the knowledge base");
  if ((evidence.recallConfidence ?? 0) < 0.2) missing.push("matching fix recipes or error patterns");
  if (evidence.verificationStalled) missing.push("productive verification results (loop stalled)");
  if (missing.length > 0) {
    lines.push(`Missing signals: ${missing.join("; ")}.`);
    lines.push("");
  }

  lines.push("Recommended actions before generating code:");
  lines.push("- Ask the user targeted clarifying questions about requirements or constraints.");
  lines.push("- Suggest running available verification tools (linter, type checker, tests) to gather evidence.");
  lines.push("- Retrieve relevant documentation via knowledge search before proceeding.");
  lines.push("- Present multiple options with trade-offs rather than a single uncertain guess.");
  lines.push("");
  lines.push(`Risk profile: ${riskProfile}. Prefer cautious, evidence-gathering responses.`);
  lines.push("</synesis_uncertainty_framing>");

  return lines.join("\n");
}

export class PhaseModelOrchestrator {
  private stats: OrchestratorStats = {
    decisions: 0,
    pulseCount: 0,
    coreCount: 0,
    horizonCount: 0,
    deterministicCount: 0,
    constrainedCount: 0,
    inferenceFirstCount: 0,
    abstainCount: 0,
    escalationCount: 0,
    deescalationCount: 0,
    byPhase: { explore: 0, planning: 0, implementation: 0, validation: 0 },
  };

  private lastTierBySession = new Map<string, EffortTier>();
  private thresholds: DecisionMatrixThresholds = { ...DEFAULT_THRESHOLDS };
  private publicOfferingTierByClientId = new Map<string, EffortTier>();

  constructor(private readonly claudeTierMap: Record<string, EffortTier> = {}) {}

  /**
   * Registry poll pushes active Relay offerings (client_model_id → effort tier).
   * Keys must be lowercase (matches admin normalization).
   */
  setPublicOfferingTiers(entries: Array<{ clientId: string; tier: EffortTier }>): void {
    this.publicOfferingTierByClientId.clear();
    for (const e of entries) {
      const k = e.clientId.trim().toLowerCase();
      if (!k || !SYNESIS_TIER_IDS.has(e.tier)) continue;
      this.publicOfferingTierByClientId.set(k, e.tier);
    }
  }

  setThresholds(t: Partial<DecisionMatrixThresholds>): void {
    Object.assign(this.thresholds, t);
  }

  getThresholds(): DecisionMatrixThresholds {
    return { ...this.thresholds };
  }

  decide(ctx: OrchestratorContext, sessionKey?: string): OrchestratorDecision {
    const reasons: string[] = [];
    const phase = detectPhase(ctx.latestUserText, ctx.workingPhase ?? "implementation");
    const ev = ctx.evidence ?? {};
    const th = this.thresholds;

    let tier: EffortTier;
    let decisionPath: DecisionPath;
    let uncertaintyFraming: string | undefined;

    if (ctx.decisionMatrixEnabled && hasEvidenceSignals(ev)) {
      const result = this.classifyDecisionPath(ev, ctx.riskProfile ?? "standard", phase, ctx.latestUserText, th, ctx);
      decisionPath = result.path;
      tier = result.tier;
      uncertaintyFraming = result.uncertaintyFraming;
      reasons.push(...result.reasons);
    } else {
      const result = this.classifyLegacy(ctx, phase);
      decisionPath = "inference_first";
      tier = result.tier;
      reasons.push(...result.reasons);
    }

    // Escalation triggers that apply across all paths
    const escalationResult = this.applyEscalationOverrides(tier, ev, ctx.riskProfile ?? "standard", th, reasons);
    tier = escalationResult.tier;

    // Respect explicit tier (public offerings, synesis ids, Claude family wire ids, env map)
    const requestedNormalized = (ctx.requestedModel ?? "").trim().toLowerCase();
    const explicitRoutingRequested = requestedNormalized !== "" && requestedNormalized !== "auto";
    const publicOfferingTier = explicitRoutingRequested
      ? this.publicOfferingTierByClientId.get(requestedNormalized)
      : undefined;
    const mode = ctx.modelSelectionMode ?? "respect_explicit";
    const resolvedExplicit = explicitRoutingRequested
      ? (
          publicOfferingTier
            ? { tier: publicOfferingTier, reason: "public_offering" as const }
            : resolveExplicitTierFromRequestedModel(ctx.requestedModel, this.claudeTierMap)
        )
      : null;
    if (resolvedExplicit) {
      if (mode === "lock") {
        tier = resolvedExplicit.tier;
        reasons.push("explicit_model_lock");
      } else if (mode === "preference") {
        if (!(ctx.riskProfile === "high" && resolvedExplicit.tier === "synesis-pulse")) {
          tier = resolvedExplicit.tier;
          reasons.push("explicit_model_preference");
        } else {
          reasons.push("preference_overridden_high_risk");
        }
      } else if (!(ctx.riskProfile === "high" && resolvedExplicit.tier === "synesis-pulse")) {
        tier = resolvedExplicit.tier;
        if (resolvedExplicit.reason === "public_offering") {
          reasons.push("explicit_public_offering");
        } else if (resolvedExplicit.reason === "synesis_exact") {
          reasons.push("explicit_requested_tier");
        } else if (resolvedExplicit.reason === "env_map") {
          reasons.push("explicit_claude_tier_map");
        } else {
          reasons.push("explicit_claude_family_tier");
        }
      } else {
        reasons.push("escalated_over_explicit_pulse_due_to_high_risk");
      }
    } else if (requestedNormalized === "auto" || requestedNormalized === "") {
      reasons.push("model_auto_default");
    }

    const maxOutputTokens = tierOutput(tier, phase);

    // Track escalation relative to previous tier for this session
    let escalated = escalationResult.wasEscalated;
    let escalationReason = escalationResult.reason;
    if (sessionKey) {
      const prev = this.lastTierBySession.get(sessionKey);
      if (prev && TIER_ORDER[tier] > TIER_ORDER[prev]) {
        escalated = true;
        if (!escalationReason) escalationReason = `tier_increased_${prev}_to_${tier}`;
        this.stats.escalationCount++;
      } else if (prev && TIER_ORDER[tier] < TIER_ORDER[prev]) {
        this.stats.deescalationCount++;
      }
      this.lastTierBySession.set(sessionKey, tier);
    }

    this.stats.decisions++;
    if (tier === "synesis-pulse") this.stats.pulseCount++;
    if (tier === "synesis-core") this.stats.coreCount++;
    if (tier === "synesis-horizon") this.stats.horizonCount++;
    this.stats.byPhase[phase]++;

    switch (decisionPath) {
      case "deterministic": this.stats.deterministicCount++; break;
      case "constrained": this.stats.constrainedCount++; break;
      case "inference_first": this.stats.inferenceFirstCount++; break;
      case "abstain": this.stats.abstainCount++; break;
    }

    let selectedModel: string = tier;
    if (publicOfferingTier && requestedNormalized && tier === publicOfferingTier) {
      selectedModel = requestedNormalized;
    }

    return {
      selectedModel,
      phase,
      tier,
      decisionPath,
      maxOutputTokens,
      reasons,
      escalated,
      escalationReason,
      uncertaintyFraming,
    };
  }

  /**
   * Evidence-aware four-path classification (Decision Policy Matrix).
   */
  private classifyDecisionPath(
    ev: EvidenceSignals,
    riskProfile: string,
    phase: WorkflowPhase,
    userText: string,
    th: DecisionMatrixThresholds,
    ctx: OrchestratorContext,
  ): { path: DecisionPath; tier: EffortTier; reasons: string[]; uncertaintyFraming?: string } {
    const recallConf = ev.recallConfidence ?? 0;
    const evidConf = ev.evidenceConfidence ?? 0;
    const recallRoute = ev.recallRouting;
    const stalled = ev.verificationStalled ?? false;

    // 1. Deterministic Answer Path
    if (
      recallRoute === "bypass" &&
      recallConf >= th.deterministicPathThreshold &&
      !stalled
    ) {
      return {
        path: "deterministic",
        tier: "synesis-pulse",
        reasons: ["deterministic_path", `recall_conf=${recallConf.toFixed(2)}`],
      };
    }

    // 2. Constrained Prompt Path
    if (
      recallRoute === "enrich" ||
      (evidConf >= th.constrainedPathThreshold && ev.evidenceAuthoritative)
    ) {
      const reasons = ["constrained_path"];
      if (recallRoute === "enrich") reasons.push(`recall_enrich_conf=${recallConf.toFixed(2)}`);
      if (evidConf >= th.constrainedPathThreshold) reasons.push(`evidence_conf=${evidConf.toFixed(2)}`);
      return {
        path: "constrained",
        tier: "synesis-core",
        reasons,
      };
    }

    // 3. Abstain Path — insufficient evidence + high risk
    if (evidConf < th.abstainEvidenceFloor && riskProfile === "high") {
      return {
        path: "abstain",
        tier: "synesis-core",
        reasons: ["abstain_path", `evidence_conf=${evidConf.toFixed(2)}`, "risk_high"],
        uncertaintyFraming: buildUncertaintyFraming(ev, riskProfile),
      };
    }

    // 4. Inference-First Path (default)
    let tier: EffortTier = "synesis-core";
    const reasons = ["inference_first_path"];

    if (riskProfile === "high") {
      tier = "synesis-horizon";
      reasons.push("risk_profile_high");
    } else if (phase === "validation") {
      tier = "synesis-pulse";
      reasons.push("validation_fast_path");
    } else if (phase === "planning" && ctx.planningUseHorizon !== false) {
      tier = "synesis-horizon";
      reasons.push("planning_horizon");
    } else if (
      phase === "planning" &&
      /\b(complex|multi|migration|critical|security)\b/i.test(userText)
    ) {
      tier = "synesis-horizon";
      reasons.push("complex_planning");
    }

    return { path: "inference_first", tier, reasons };
  }

  /**
   * Legacy keyword-only routing when decision matrix is disabled or
   * no evidence signals are present (backward-compatible).
   */
  private classifyLegacy(
    ctx: OrchestratorContext,
    phase: WorkflowPhase,
  ): { tier: EffortTier; reasons: string[] } {
    const reasons: string[] = [];

    if (ctx.riskProfile === "high") {
      return { tier: "synesis-horizon", reasons: ["risk_profile_high"] };
    }
    if (ctx.riskProfile === "low" && phase === "validation") {
      return { tier: "synesis-pulse", reasons: ["low_risk_validation"] };
    }
    if (phase === "planning" && ctx.planningUseHorizon !== false) {
      return { tier: "synesis-horizon", reasons: ["planning_horizon"] };
    }
    if (
      phase === "planning" &&
      /\b(complex|multi|migration|critical|security)\b/i.test(ctx.latestUserText)
    ) {
      return { tier: "synesis-horizon", reasons: ["complex_planning"] };
    }
    if (phase === "validation") {
      return { tier: "synesis-pulse", reasons: ["validation_fast_path"] };
    }

    reasons.push("default_balanced");
    return { tier: "synesis-core", reasons };
  }

  /**
   * Cross-cutting escalation overrides applied after path classification.
   */
  private applyEscalationOverrides(
    baseTier: EffortTier,
    ev: EvidenceSignals,
    riskProfile: string,
    th: DecisionMatrixThresholds,
    reasons: string[],
  ): { tier: EffortTier; wasEscalated: boolean; reason?: string } {
    let tier = baseTier;
    let wasEscalated = false;
    let reason: string | undefined;

    // High risk forces at minimum core
    if (riskProfile === "high" && TIER_ORDER[tier] < TIER_ORDER["synesis-core"]) {
      tier = "synesis-core";
      wasEscalated = true;
      reason = "risk_profile_high_floor";
      reasons.push(reason);
    }

    // Repeated failed verifications escalate to horizon
    const failedVerifs = ev.consecutiveFailedVerifications ?? 0;
    if (failedVerifs >= th.escalationFailedVerifLimit) {
      if (TIER_ORDER[tier] < TIER_ORDER["synesis-horizon"]) {
        tier = "synesis-horizon";
        wasEscalated = true;
        reason = `failed_verifications=${failedVerifs}`;
        reasons.push("escalated_failed_verifications");
      }
    }

    // Stalled verification loop with multiple rounds
    const round = ev.verificationRound ?? 0;
    if (ev.verificationStalled && round >= 2) {
      if (TIER_ORDER[tier] < TIER_ORDER["synesis-horizon"]) {
        tier = "synesis-horizon";
        wasEscalated = true;
        reason = `stalled_verification_round=${round}`;
        reasons.push("escalated_stalled_verification");
      }
    }

    return { tier, wasEscalated, reason };
  }

  getLastTier(sessionKey: string): EffortTier | undefined {
    return this.lastTierBySession.get(sessionKey);
  }

  getStats(): OrchestratorStats {
    return {
      ...this.stats,
      byPhase: { ...this.stats.byPhase },
    };
  }
}

function hasEvidenceSignals(ev: EvidenceSignals): boolean {
  return (
    ev.recallConfidence !== undefined ||
    ev.recallRouting !== undefined ||
    ev.evidenceConfidence !== undefined ||
    ev.verificationRound !== undefined ||
    ev.consecutiveFailedVerifications !== undefined
  );
}
