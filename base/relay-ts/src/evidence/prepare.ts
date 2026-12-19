import type { AppConfig } from "../config.js";
import type { KnowledgeResolveContext, KnowledgeSearchService } from "../state/knowledge-search.js";
import { runEvidencePrefetch, runPatternPrefetch } from "./fast-path.js";

/** Prefer a specific diagnostic over generic examples. Never add a second lookup on timeout. */
export async function prepareEvidence(input: {
  config: AppConfig;
  content: unknown;
  workingPhase?: string;
  knowledgeSearch: KnowledgeSearchService;
  context: KnowledgeResolveContext;
  protocol: "openai" | "claude";
  logger: { info(record: Record<string, unknown>, message: string): void };
}) {
  const { config, content, knowledgeSearch, context, workingPhase } = input;
  const text = typeof content === "string" ? content : "";
  const timeout = config.SYNESIS_RELAY_EVIDENCE_PREFETCH_TIMEOUT_MS;
  const prefetchResult = text && config.SYNESIS_RELAY_EVIDENCE_PREFETCH_ENABLED
    ? await runEvidencePrefetch(text, knowledgeSearch, timeout, config.SYNESIS_RELAY_EVIDENCE_CONFIDENCE_MIN,
      { retryEnabled: config.SYNESIS_RELAY_EVIDENCE_PREFETCH_RETRY_ENABLED }, context)
    : undefined;
  const patternResult = text && config.SYNESIS_RELAY_PATTERN_RECALL_ENABLED && !prefetchResult?.matched
    ? await runPatternPrefetch(text, knowledgeSearch, timeout, workingPhase, context)
    : undefined;
  const match = prefetchResult?.matched ? prefetchResult : patternResult;
  if (match?.matched) {
    const event = prefetchResult?.matched ? "evidence_prefetch_result" : "pattern_prefetch_result";
    input.logger.info({
      pattern: prefetchResult?.pattern ?? patternResult?.intent?.skillFamily,
      hasEvidence: Boolean(match.evidence),
      timedOut: match.timedOut,
      latencyMs: Math.round(match.latencyMs),
      confidence: match.confidence,
      authoritative: prefetchResult?.authoritative,
    }, input.protocol === "claude" ? `${event}_claude` : event);
  }
  return { prefetchResult, patternResult, confidence: match?.confidence ?? 0 };
}
