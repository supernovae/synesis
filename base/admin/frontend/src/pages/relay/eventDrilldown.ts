import type { RelaySessionEventRow } from "../../api/hooks";

export interface TrajectoryHighlight {
  label: string;
  value: string;
  tone?: "good" | "warn" | "neutral";
}

export type EventDiagnosticPreset =
  | "vercel_sdk_errors"
  | "missing_tool_results"
  | "edit_context_miss"
  | "transition_quality_risk";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readBoolean(record: Record<string, unknown> | null | undefined, key: string): boolean | null {
  if (!record) return null;
  const v = record[key];
  if (typeof v === "boolean") return v;
  return null;
}

function readNumber(record: Record<string, unknown> | null | undefined, key: string): number | null {
  if (!record) return null;
  const v = record[key];
  if (typeof v === "number" && Number.isFinite(v)) return v;
  return null;
}

function readString(record: Record<string, unknown> | null | undefined, key: string): string | null {
  if (!record) return null;
  const v = record[key];
  if (typeof v === "string" && v.trim()) return v.trim();
  return null;
}

export function eventKinds(events: RelaySessionEventRow[]): string[] {
  return Array.from(new Set(events.map((ev) => ev.event_kind))).sort();
}

export function eventKindCount(events: RelaySessionEventRow[], kind: string): number {
  return events.filter((ev) => ev.event_kind === kind).length;
}

export function filterEventsByKinds(events: RelaySessionEventRow[], selectedKinds: string[]): RelaySessionEventRow[] {
  if (selectedKinds.length === 0) return events;
  return events.filter((ev) => selectedKinds.includes(ev.event_kind));
}

function hasTruthyFlag(record: Record<string, unknown> | null | undefined, key: string): boolean {
  if (!record) return false;
  const value = record[key];
  return value === true || value === "true" || value === 1 || value === "1";
}

function hasVercelSdkErrorFlag(ev: RelaySessionEventRow): boolean {
  if (!isRecord(ev.metadata_json)) return false;
  return hasTruthyFlag(ev.metadata_json, "vercel_ai_sdk_error");
}

function hasMissingToolResultsFlag(ev: RelaySessionEventRow): boolean {
  if (!isRecord(ev.metadata_json)) return false;
  return hasTruthyFlag(ev.metadata_json, "missing_tool_results");
}

function hasEditContextMissFlag(ev: RelaySessionEventRow): boolean {
  const detail = (ev.detail || "").toLowerCase();
  if (
    detail.includes("edit_context_miss")
    || detail.includes("string to replace not found")
    || detail.includes("replace_all is false")
  ) {
    return true;
  }
  if (!isRecord(ev.metadata_json)) return false;
  const reason = ev.metadata_json["reason"];
  if (typeof reason === "string" && reason.trim().toLowerCase() === "edit_context_miss") {
    return true;
  }
  return false;
}

function hasTransitionQualityRiskFlag(ev: RelaySessionEventRow): boolean {
  const eventKind = ev.event_kind || "";
  if (eventKind === "state_transition_quality_calibration_v1" || eventKind === "state_transition_quality_global_calibration_v1") {
    return true;
  }
  if (!isRecord(ev.metadata_json)) return false;

  if (eventKind === "state_transition_v1") {
    const quality = isRecord(ev.metadata_json.quality) ? ev.metadata_json.quality : null;
    const label = readString(quality, "label");
    const score = readNumber(quality, "score");
    return label === "regressed" || label === "reground_required" || (score !== null && score < 0);
  }

  const trainingSignals = isRecord(ev.metadata_json.training_signals) ? ev.metadata_json.training_signals : null;
  const qualityLabel = readString(trainingSignals, "state_transition_quality_label");
  const qualityScore = readNumber(trainingSignals, "state_transition_quality_score");
  return qualityLabel === "regressed" || qualityLabel === "reground_required" || (qualityScore !== null && qualityScore < 0);
}

export function filterEventsByDiagnosticPreset(
  events: RelaySessionEventRow[],
  preset: EventDiagnosticPreset | null,
): RelaySessionEventRow[] {
  if (!preset) return events;
  if (preset === "vercel_sdk_errors") return events.filter((ev) => hasVercelSdkErrorFlag(ev));
  if (preset === "missing_tool_results") return events.filter((ev) => hasMissingToolResultsFlag(ev));
  if (preset === "transition_quality_risk") return events.filter((ev) => hasTransitionQualityRiskFlag(ev));
  return events.filter((ev) => hasEditContextMissFlag(ev));
}

export function diagnosticPresetCount(events: RelaySessionEventRow[], preset: EventDiagnosticPreset): number {
  return filterEventsByDiagnosticPreset(events, preset).length;
}

export function trajectoryHighlights(ev: RelaySessionEventRow): TrajectoryHighlight[] {
  if (ev.event_kind !== "request_trajectory_v1" || !isRecord(ev.metadata_json)) return [];
  const out: TrajectoryHighlight[] = [];
  const taskBucket = readString(ev.metadata_json, "task_bucket");
  if (taskBucket) out.push({ label: "Bucket", value: taskBucket, tone: "neutral" });
  const verification = isRecord(ev.metadata_json.verification) ? ev.metadata_json.verification : null;
  const tools = isRecord(ev.metadata_json.tools) ? ev.metadata_json.tools : null;
  const trainingSignals = isRecord(ev.metadata_json.training_signals) ? ev.metadata_json.training_signals : null;
  const completionBlocked = readBoolean(verification, "completion_gate_blocked");
  if (completionBlocked !== null) {
    out.push({
      label: "Completion gate",
      value: completionBlocked ? "blocked" : "pass",
      tone: completionBlocked ? "warn" : "good",
    });
  }
  const criticBlocked = readBoolean(verification, "critic_blocked");
  if (criticBlocked !== null) {
    out.push({
      label: "Critic",
      value: criticBlocked ? "blocked" : "pass",
      tone: criticBlocked ? "warn" : "good",
    });
  }
  const firstPass = readBoolean(verification, "first_pass_verify_ok");
  if (firstPass !== null) {
    out.push({
      label: "First-pass verify",
      value: firstPass ? "ok" : "no",
      tone: firstPass ? "good" : "warn",
    });
  }
  const stalled = readBoolean(verification, "stalled");
  if (stalled !== null) {
    out.push({
      label: "Verification",
      value: stalled ? "stalled" : "active",
      tone: stalled ? "warn" : "neutral",
    });
  }
  const parserCoverage = readNumber(verification, "structured_error_coverage");
  if (parserCoverage !== null) {
    out.push({
      label: "Parser coverage",
      value: `${(parserCoverage * 100).toFixed(1)}%`,
      tone: parserCoverage >= 0.5 ? "good" : "warn",
    });
  }
  const blindRetryCount = readNumber(tools, "blind_retry_count");
  if (blindRetryCount !== null) {
    out.push({
      label: "Blind retries",
      value: String(blindRetryCount),
      tone: blindRetryCount > 0 ? "warn" : "good",
    });
  }
  const qualityLabel = readString(trainingSignals, "state_transition_quality_label");
  if (qualityLabel) {
    out.push({
      label: "Transition",
      value: qualityLabel,
      tone: qualityLabel === "forward_progress" ? "good" : (qualityLabel === "stalled" ? "neutral" : "warn"),
    });
  }
  const qualityScore = readNumber(trainingSignals, "state_transition_quality_score");
  if (qualityScore !== null) {
    out.push({
      label: "Quality score",
      value: qualityScore.toFixed(3),
      tone: qualityScore >= 0.2 ? "good" : (qualityScore < 0 ? "warn" : "neutral"),
    });
  }
  const globalScope = readString(trainingSignals, "state_transition_quality_global_scope");
  if (globalScope) {
    out.push({
      label: "Global scope",
      value: globalScope,
      tone: globalScope === "none" ? "warn" : "neutral",
    });
  }
  const calibrationSamples = readNumber(trainingSignals, "state_transition_quality_calibration_samples");
  if (calibrationSamples !== null) {
    out.push({
      label: "Calibration samples",
      value: String(calibrationSamples),
      tone: calibrationSamples >= 12 ? "good" : "warn",
    });
  }
  return out;
}
