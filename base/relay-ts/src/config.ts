import { relayEnv } from "./relay-env.js";
import { z } from "zod";
import { validatePatPepperRequirement } from "@synesis/auth-contracts";

const EnvSchema = z.object({
  PORT: z.coerce.number().default(8000),
  HOST: z.string().default("0.0.0.0"),
  LOG_LEVEL: z.string().default("info"),
  SYNESIS_RELAY_ADMIN_API_URL: z.string().default("http://synesis-admin.synesis-admin.svc.cluster.local:8080"),
  SYNESIS_INTERNAL_SERVICE_TOKEN: z.string().optional(),
  SYNESIS_RELAY_TIER_POLL_INTERVAL: z.coerce.number().default(60),
  SYNESIS_RELAY_DEFAULT_TIER: z.string().default("synesis-core"),
  SYNESIS_RELAY_OPENAI_COMPAT_BASE_URL: z.string().default("https://openrouter.ai/api/v1"),
  SYNESIS_RELAY_OPENAI_COMPAT_API_KEY: z.string().default(""),
  SYNESIS_RELAY_SAWTOOTH_CHECKPOINT_TOOL_CALLS: z.coerce.number().default(12),
  SYNESIS_RELAY_SESSION_REDIS_URL: z.string().default("redis://localhost:6379/3"),
  // Helm may store SQLAlchemy async URLs in synesis-admin-db-url; node-pg rejects +asyncpg.
  SYNESIS_RELAY_ADMIN_DB_URL: z
    .string()
    .default("")
    .transform((v) => {
      const t = (v ?? "").trim();
      if (!t) return "";
      const asyncPgPrefix = "postgresql+asyncpg://";
      return t.toLowerCase().startsWith(asyncPgPrefix)
        ? `postgresql://${t.slice(asyncPgPrefix.length)}`
        : t;
    }),
  SYNESIS_PAT_PEPPER: z.string().default(""),
  SYNESIS_REQUIRE_PAT_PEPPER: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_ALLOW_OPAQUE_BEARER: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_OIDC_ISSUER_URL: z.string().default(""),
  SYNESIS_OIDC_INTERNAL_ISSUER_URL: z.string().default(""),
  SYNESIS_OIDC_ALLOWED_CLIENT_IDS: z.string().default("synesis-harness"),
  SYNESIS_OIDC_REQUIRED_ROLES: z.string().default("synesis-user,synesis-org-admin,synesis-admin"),
  SYNESIS_OIDC_JWKS_CACHE_TTL_MS: z.coerce.number().default(300_000),
  SYNESIS_OPENFGA_API_URL: z.string().default(""),
  SYNESIS_OPENFGA_STORE_ID: z.string().default(""),
  SYNESIS_OPENFGA_MODEL_ID: z.string().default(""),
  SYNESIS_OPENFGA_AUTH_TOKEN: z.string().default(""),
  SYNESIS_RELAY_DB_POOL_MAX: z.coerce.number().default(20),
  SYNESIS_RELAY_DB_POOL_IDLE_MS: z.coerce.number().default(30000),
  SYNESIS_RELAY_DB_POOL_CONN_TIMEOUT_MS: z.coerce.number().default(3000),
  SYNESIS_RELAY_WRITE_QUEUE_MAX: z.coerce.number().default(10000),
  SYNESIS_RELAY_WRITE_FLUSH_INTERVAL_MS: z.coerce.number().default(50),
  SYNESIS_RELAY_SESSION_TTL_MS: z.coerce.number().default(14_400_000),
  SYNESIS_RELAY_VALIDATION_MAX_RAW_CHARS: z.coerce.number().default(48_000),
  SYNESIS_RELAY_TOOL_OUTPUT_TRIM_GUIDED_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_TOOL_OUTPUT_TRIM_MAX_LINES: z.coerce.number().default(50),
  SYNESIS_RELAY_TOOL_OUTPUT_TRIM_PREVIEW_LINES: z.coerce.number().default(20),
  SYNESIS_RELAY_TASK_PRUNING_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_TASK_PRUNING_MIN_LINES: z.coerce.number().default(80),
  SYNESIS_RELAY_TASK_PRUNING_KEEP_MAX_LINES: z.coerce.number().default(30),
  SYNESIS_RELAY_TASK_PRUNING_CONTEXT_RADIUS: z.coerce.number().default(1),
  SYNESIS_RELAY_TASK_PRUNING_RECENT_EXEMPT: z.coerce.number().default(8),
  SYNESIS_RELAY_VALIDATION_MAX_FINDINGS: z.coerce.number().default(30),
  SYNESIS_RELAY_VALIDATION_INCLUDE_RAW: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_VALIDATION_TIER_C_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_VALIDATION_TIER_C_ROLE: z.string().default("coder-normalizer"),
  SYNESIS_RELAY_VALIDATION_TIER_C_TIMEOUT_MS: z.coerce.number().default(1500),
  SYNESIS_RELAY_VALIDATION_TIER_C_MAX_INPUT_CHARS: z.coerce.number().default(24000),
  SYNESIS_RELAY_VALIDATION_TIER_C_MAX_FINDINGS: z.coerce.number().default(8),
  SYNESIS_RELAY_REDUCERS_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_REDUCER_DISABLED_FAMILIES: z
    .string()
    .default(""),
  SYNESIS_RELAY_REDUCER_MIN_CONFIDENCE: z.coerce.number().default(0.6),
  SYNESIS_RELAY_REDUCER_PROFILE: z
    .enum(["balanced", "aggressive", "ultra"])
    .default("balanced"),
  SYNESIS_RELAY_WORKING_FRAME_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_PROJECT_MANIFEST_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_FRAME_MAX_FILES: z.coerce.number().default(12),
  SYNESIS_RELAY_MANIFEST_TEMPLATES_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_STRUCTURAL_CRITIC_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_MCP_TOOLS_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_PERSIST_USAGE_TO_DB: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),

  // Safety limits
  SYNESIS_RELAY_POLICY_HARD_REJECT_AFTER: z.coerce.number().default(6),
  /** Policy limit for session input tokens (governance may lower). Enforced mode rejects above this. */
  SYNESIS_RELAY_SESSION_SOFT_MAX_INPUT_TOKENS: z.coerce.number().default(2_000_000),
  /** Hard safety ceiling — always reject above this in both modes. */
  SYNESIS_RELAY_SESSION_MAX_INPUT_TOKENS: z.coerce.number().default(2_000_000),
  /** `audit`: warn above policy soft limit but allow until hard max; `enforced`: reject at policy limit. */
  SYNESIS_RELAY_SESSION_BUDGET_MODE: z.enum(["audit", "enforced"]).default("enforced"),
  /** Outbound model-admission mode based on estimated prompt+tool schema footprint. */
  SYNESIS_RELAY_CONTEXT_ADMISSION_MODE: z
    .enum(["advisory", "hybrid", "enforced"])
    .default("hybrid"),
  /** Advisory threshold for estimated outbound input tokens (0 disables warning threshold). */
  SYNESIS_RELAY_CONTEXT_ADMISSION_WARN_TOKENS: z.coerce.number().default(200_000),
  /** Hard safety threshold for estimated outbound input tokens (0 disables hard admission reject). */
  SYNESIS_RELAY_CONTEXT_ADMISSION_HARD_TOKENS: z.coerce.number().default(262_000),
  /** Enable the context budget manager for proactive tiered compaction. */
  SYNESIS_RELAY_CONTEXT_BUDGET_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  /**
   * Compaction aggressiveness mode.
   * - `minimal`: safe dedup only (repeated reads, passed verifications); heavy compaction
   *   reserved for emergency near model limit. Trusts client harness to manage its own context.
   * - `aggressive`: full 5-strategy soft compaction + heavy checkpoint at lower thresholds.
   *   Use for clients with weak context management.
   */
  SYNESIS_RELAY_CONTEXT_BUDGET_COMPACTION_MODE: z
    .enum(["minimal", "aggressive"])
    .default("minimal"),
  /** Override the default context ceiling for budget policy (0 = use CONTEXT_ADMISSION_HARD_TOKENS). */
  SYNESIS_RELAY_CONTEXT_BUDGET_CEILING_TOKENS: z.coerce.number().default(0),
  /** Output token reserve subtracted from budget ceiling. */
  SYNESIS_RELAY_CONTEXT_BUDGET_OUTPUT_RESERVE: z.coerce.number().default(10_000),
  /** Sticky boundary epoch interval: re-anchor every N requests (0 = every request). */
  SYNESIS_RELAY_SCOPE_EPOCH_INTERVAL: z.coerce.number().default(10),
  /** Sticky boundary message growth threshold before re-anchor. */
  SYNESIS_RELAY_SCOPE_MESSAGE_GROWTH_THRESHOLD: z.coerce.number().default(80),
  /** Snap-to-grid bucket size for objective scope pruning (0 = disabled). */
  SYNESIS_RELAY_SCOPE_BUCKET_SIZE: z.coerce.number().default(50),
  /** Cap `maxOutputTokens` sent to the provider (runaway output safety). Explicit 0 disables. */
  SYNESIS_RELAY_MAX_OUTPUT_TOKENS_SAFETY_CEILING: z.coerce.number().default(65536),
  SYNESIS_RELAY_CONSECUTIVE_TOOL_CALLS_LIMIT: z.coerce.number().default(25),
  SYNESIS_RELAY_CONSECUTIVE_TOOL_CALLS_PIVOT: z.coerce.number().default(15),
  SYNESIS_RELAY_STAGNANT_TOOL_CYCLES_LIMIT: z.coerce.number().default(8),
  SYNESIS_RELAY_TOOL_LOOP_NO_USER_ACK_LIMIT: z.coerce.number().default(4),
  SYNESIS_RELAY_TOOL_LOOP_SOFT_FAIL_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_QWEN_STAGNATION_WINDOW: z.coerce.number().default(8),
  SYNESIS_RELAY_QWEN_STAGNATION_THRESHOLD: z.coerce.number().default(3),
  SYNESIS_RELAY_QWEN_PLAN_NO_ACTION_LIMIT: z.coerce.number().default(4),
  SYNESIS_RELAY_QWEN_EDIT_RETRY_LIMIT: z.coerce.number().default(3),
  SYNESIS_RELAY_QWEN_RESUME_NUDGE_COOLDOWN_TURNS: z.coerce.number().default(2),
  SYNESIS_RELAY_GOVERNANCE_PROFILE: z
    .enum(["safety_strict", "balanced_completion", "strict_control"])
    .default("balanced_completion"),

  // Per-user rate limiting (sliding window)
  SYNESIS_RELAY_RATE_LIMIT_WINDOW_MS: z.coerce.number().default(60_000),
  SYNESIS_RELAY_RATE_LIMIT_MAX_REQUESTS: z.coerce.number().default(30),
  SYNESIS_RELAY_GLOBAL_RATE_LIMIT_MAX: z.coerce.number().default(1200),
  SYNESIS_RELAY_GLOBAL_RATE_LIMIT_WINDOW: z.string().default("1 minute"),
  // Hourly token throttle (warn-only by default; complements request-rate limiting)
  SYNESIS_RELAY_HOURLY_TOKEN_THROTTLE_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_HOURLY_TOKEN_THROTTLE_WINDOW_MS: z.coerce.number().default(3_600_000),
  SYNESIS_RELAY_HOURLY_TOKEN_THROTTLE_SESSION_LIMIT: z.coerce.number().default(10_000_000),
  SYNESIS_RELAY_HOURLY_TOKEN_THROTTLE_USER_LIMIT: z.coerce.number().default(20_000_000),

  // Circuit breaker for model providers
  SYNESIS_RELAY_BREAKER_FAILURE_THRESHOLD: z.coerce.number().default(5),
  SYNESIS_RELAY_BREAKER_RECOVERY_TIMEOUT_MS: z.coerce.number().default(60_000),
  SYNESIS_RELAY_BREAKER_HALF_OPEN_MAX: z.coerce.number().default(1),

  // Diagnostics ring buffer
  SYNESIS_RELAY_DIAGNOSTIC_RING_MAX: z.coerce.number().default(100),

  // Artifact store bounds (memory safety when feature is enabled)
  SYNESIS_RELAY_ARTIFACT_MAX_COUNT: z.coerce.number().default(500),
  SYNESIS_RELAY_ARTIFACT_TTL_MS: z.coerce.number().default(3_600_000),
  SYNESIS_RELAY_ARTIFACT_MAX_PAYLOAD_BYTES: z.coerce.number().default(5_242_880),
  /** Also persist artifact payload bytes to Redis (same id) for cross-pod `synesis_artifact_retrieve` without sticky sessions. */
  SYNESIS_RELAY_ARTIFACT_REDIS_REPLICA_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() === "true"),
  /** Generic tool-blob tier (e.g. large payloads) — uses session Redis. */
  SYNESIS_RELAY_TOOL_BLOB_REDIS_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_TOOL_BLOB_REDIS_MAX_BYTES: z.coerce.number().default(5_242_880),
  SYNESIS_RELAY_TOOL_BLOB_REDIS_TTL_S: z.coerce.number().default(3600),

  // Policy engine repeat-map bounds (memory safety)
  SYNESIS_RELAY_POLICY_REPEAT_MAP_MAX: z.coerce.number().default(5000),
  SYNESIS_RELAY_POLICY_REPEAT_ENTRY_TTL_MS: z.coerce.number().default(1_800_000),

  // Task intake + plan graph governance
  SYNESIS_RELAY_TASK_INTAKE_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_PLAN_GRAPH_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_PROMPT_INTAKE_STEER_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_EXECUTION_GOVERNOR_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_EXECUTION_GOVERNOR_SOFT_FAIL_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_PHASE_EXECUTION_POLICY_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_PHASE_EXECUTION_POLICY_FAMILIES: z
    .string()
    .default("qwen3-coder")
    .transform((v) => v.split(",").map((part) => part.trim().toLowerCase()).filter(Boolean)),
  SYNESIS_RELAY_GOVERNANCE_DISABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  /** Enable the provider-agnostic prefix optimizer (stable-first message layout; now "none" markers
   * after DashScope removal to enable full vLLM KV cache reporting). */
  SYNESIS_RELAY_PREFIX_OPTIMIZER_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  /** DashScope explicit context cache markers. `off` is safe default; `canary` gates by session hash; `auto` enables for all DashScope tiers. */
  SYNESIS_RELAY_DASHSCOPE_EXPLICIT_CACHE_MODE: z
    .enum(["off", "canary", "auto"])
    .default("off"),
  SYNESIS_RELAY_DASHSCOPE_EXPLICIT_CACHE_CANARY_PCT: z.coerce.number().default(10),
  SYNESIS_RELAY_DASHSCOPE_EXPLICIT_CACHE_MAX_MARKERS: z.coerce.number().default(3),
  SYNESIS_RELAY_CACHE_POLICY_CONTROLLER_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_CACHE_POLICY_MISS_STREAK_THRESHOLD: z.coerce.number().default(2),
  SYNESIS_RELAY_CACHE_POLICY_TELEMETRY_MISSING_THRESHOLD: z.coerce.number().default(2),
  SYNESIS_RELAY_CACHE_POLICY_PREMIUM_WRITE_STREAK_THRESHOLD: z.coerce.number().default(2),
  SYNESIS_RELAY_CACHE_POLICY_RETRY_RISK_STAGNANT_CYCLES: z.coerce.number().default(2),
  SYNESIS_RELAY_CACHE_POLICY_PROVIDER_WINDOW_HOURS: z.coerce.number().default(24),
  SYNESIS_RELAY_CACHE_POLICY_PROVIDER_WINDOW_MIN_REQUESTS: z.coerce.number().default(8),
  SYNESIS_RELAY_CACHE_PRESERVING_SYSTEM_CONTEXT_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_CACHE_DEBUG_TRACE: z
    .enum(["off", "hashed"])
    .default("off"),
  SYNESIS_RELAY_USER_RUNTIME_PREFERENCES_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_USER_RUNTIME_PREFERENCES_TTL_MS: z.coerce.number().default(30 * 24 * 60 * 60 * 1000),
  SYNESIS_RELAY_MODEL_SELECTION_MODE: z
    .enum(["respect_explicit", "preference", "lock"])
    .default("respect_explicit"),
  /**
   * Architecture-aware mediation strength.
   * - off: infer/trace profiles only where diagnostics explicitly request them.
   * - observe: trace policy but do not alter context budget or prompt hints.
   * - safe: filter obvious context hazards and enforce strict structure boundaries.
   * - adaptive: active state, fact pins, evidence manifest, and one bounded repair pass.
   * - aggressive: retrieve-answer-verify-repair once for long-context tasks.
   */
  SYNESIS_RELAY_ARCHITECTURE_MEDIATION_MODE: z
    .preprocess((value) => {
      if (typeof value !== "string") return value;
      const normalized = value.trim().toLowerCase();
      if (normalized === "adapt") return "adaptive";
      if (normalized === "strict") return "aggressive";
      return normalized;
    }, z.enum(["off", "observe", "safe", "adaptive", "aggressive"]))
    .default("adaptive"),
  SYNESIS_RELAY_CLI_ACCEPTANCE_HARNESS_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),

  // Eval Gym — observer and API routes
  SYNESIS_RELAY_EVAL_OBSERVER_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_EVAL_API_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),

  // Session lifecycle — auto-rotate when no conversation_id and idle > threshold
  SYNESIS_RELAY_SESSION_INACTIVITY_ROTATION_MS: z.coerce.number().default(30 * 60 * 1000),

  // M10 feature flags (individual kill-switches for bisecting regressions)
  SYNESIS_RELAY_STABLE_PREFIX_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_JSON_COMPACTION_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_ATTENTION_POSITIONING_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_ARTIFACT_RETRIEVAL_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  /** Planner base URL for knowledge search (shared with synesis-mcp tool handlers). */
  SYNESIS_RELAY_PLANNER_URL: z.string().default(
    "http://synesis-planner-ts.synesis-planner.svc.cluster.local:8080",
  ),
  SYNESIS_RELAY_CRITIC_URL: z.string().default(
    "http://synesis-critic.synesis-models.svc.cluster.local:8080/v1",
  ),
  SYNESIS_RELAY_CRITIC_MODEL: z.string().default("synesis-critic"),
  SYNESIS_RELAY_KNOWLEDGE_SEARCH_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_WEB_SEARCH_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_EVIDENCE_PREFETCH_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_EVIDENCE_PREFETCH_TIMEOUT_MS: z.coerce.number().default(200),
  SYNESIS_RELAY_EVIDENCE_PREFETCH_RETRY_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_GOVERNANCE_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() === "true"),
  SYNESIS_RELAY_GOVERNANCE_POLL_INTERVAL_S: z.coerce.number().default(60),
  SYNESIS_RELAY_SESSION_CONTINUITY_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_SESSION_CARRY_FORWARD_BOOTSTRAP_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),

  // Phase 15: Conversation memory — durable continuity persistence to Postgres
  SYNESIS_RELAY_CONVERSATION_MEMORY_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_CROSS_CONVERSATION_RECALL_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_RECALL_MAX_AGE_MS: z.coerce.number().default(7 * 24 * 60 * 60 * 1000),

  SYNESIS_RELAY_CONTENT_DISPATCH_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),

  // Transcript pruning — evict stale tool results and condense old turns
  SYNESIS_RELAY_TRANSCRIPT_PRUNE_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_TRANSCRIPT_PRUNE_KEEP_TURNS: z.coerce.number().default(5),
  /** Max recent tool results kept at full fidelity; fallback for single-turn agent loops. 0 disables. */
  SYNESIS_RELAY_TRANSCRIPT_PRUNE_KEEP_TOOL_RESULTS: z.coerce.number().default(25),
  SYNESIS_RELAY_TRANSCRIPT_PRUNE_BUDGET_CHARS: z.coerce.number().default(60_000),
  SYNESIS_RELAY_TRANSCRIPT_PRUNE_STUB_MAX_CHARS: z.coerce.number().default(400),
  SYNESIS_RELAY_TRANSCRIPT_PRUNE_ASSISTANT_CONDENSE_CHARS: z.coerce.number().default(2000),
  /** When true, store superseded/pruned tool bytes in ArtifactStore and embed artifact_handle on stubs (H2). */
  SYNESIS_RELAY_TRANSCRIPT_PRUNE_ARTIFACT_RETENTION_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  /**
   * Max UTF-8 bytes per tool message body after JSON parse. 0 = disabled.
   * Replaces oversized tool results before reducer to avoid OOM on huge logs.
   */
  SYNESIS_RELAY_INGRESS_MAX_TOOL_MESSAGE_BYTES: z.coerce.number().default(0),

  // Harness telemetry — structured logs for lossy ops (prune, trim, ingress cap, interventions)
  SYNESIS_RELAY_HARNESS_TELEMETRY_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),

  // Recall engine — confidence-based bypass / enrichment
  SYNESIS_RELAY_RECALL_BYPASS_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_RECALL_BYPASS_CONFIDENCE_THRESHOLD: z.coerce.number().default(0.8),
  SYNESIS_RELAY_RECALL_ENRICH_THRESHOLD: z.coerce.number().default(0.4),
  SYNESIS_RELAY_EVIDENCE_CONFIDENCE_MIN: z.coerce.number().default(0.3),

  // Verification loop — language-pack-driven verification guidance
  SYNESIS_RELAY_VERIFICATION_PLAN_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_VERIFICATION_MAX_ROUNDS: z.coerce.number().default(3),
  SYNESIS_RELAY_VERIFICATION_BUDGET_MS: z.coerce.number().default(30_000),

  // Completion fidelity gate — avoid claiming completion while must-have requirements are missing.
  SYNESIS_RELAY_COMPLETION_GATE_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_COMPLETION_GATE_HARD_FAIL: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  /** When true (default), do not replace assistant text with partial-completion message during clarification-style turns. */
  SYNESIS_RELAY_COMPLETION_GATE_SKIP_CLARIFICATION: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  /** When true, completion gate also blocks finalization if verification tool outputs contain blocking failures. */
  SYNESIS_RELAY_COMPLETION_GATE_BLOCK_VERIFICATION: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  /** If completion is blocked by verification failure, suggest one bounded cleanup pass before next finalize attempt. */
  SYNESIS_RELAY_COMPLETION_GATE_BOUNDED_CLEANUP_PASS: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  /** Deterministic pre-finalization critic pass on end-turn responses. */
  SYNESIS_RELAY_PREFINALIZE_CRITIC_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  /** Optional cheap LLM critic fallback when deterministic critic blocks completion. */
  SYNESIS_RELAY_PREFINALIZE_LLM_CRITIC_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  /** Route planning-phase sessions to synesis-horizon (inference path). Default true. Set false for keyword-only horizon on planning. */
  SYNESIS_RELAY_PLANNING_USE_HORIZON: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  /** Generate a compact planner todo packet with the configured planning model for macro or explicit plan-mode turns. */
  SYNESIS_RELAY_PLANNER_TODO_PACKET_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  /** Require native todo/question tools before generating planner packets. Default false so generic clients still receive prompt-block planning. */
  SYNESIS_RELAY_PLANNER_TODO_REQUIRE_NATIVE_TOOL: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  /** Model id resolved through the tier registry for planner todo packets. */
  SYNESIS_RELAY_PLANNER_TODO_MODEL: z.string().default("coder-horizon"),
  /** Bound the planner model call so it cannot stall the developer flow. */
  SYNESIS_RELAY_PLANNER_TODO_TIMEOUT_MS: z.coerce.number().default(12000),
  /** When horizon planning fails or times out, inject a deterministic local packet instead of dropping planning guidance. */
  SYNESIS_RELAY_PLANNER_TODO_FALLBACK_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_PLANNER_TODO_MAX_OUTPUT_TOKENS: z.coerce.number().default(1400),
  SYNESIS_RELAY_PLANNER_TODO_MAX_PROMPT_CHARS: z.coerce.number().default(6000),

  // Response style flavor — markdown guidance + optional guardrail normalization.
  SYNESIS_RELAY_RESPONSE_STYLE_MODE: z
    .enum(["off", "guidance", "guardrail"])
    .default("guidance"),
  SYNESIS_RELAY_RESPONSE_STYLE_ALLOW_MERMAID: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),

  // Decision matrix — evidence-aware four-path routing (Phase 8)
  SYNESIS_RELAY_DECISION_MATRIX_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_DETERMINISTIC_PATH_THRESHOLD: z.coerce.number().default(0.85),
  SYNESIS_RELAY_CONSTRAINED_PATH_THRESHOLD: z.coerce.number().default(0.5),
  SYNESIS_RELAY_ABSTAIN_EVIDENCE_FLOOR: z.coerce.number().default(0.2),
  SYNESIS_RELAY_ESCALATION_FAILED_VERIF_LIMIT: z.coerce.number().default(2),

  // Claude compat
  SYNESIS_RELAY_CLAUDE_TOOL_SEARCH_MODE: z
    .enum(["disable", "passthrough"])
    .default("disable"),
  /** Optional JSON object: substring needle → synesis tier (checked before built-in haiku/sonnet/opus rules). */
  SYNESIS_RELAY_CLAUDE_TIER_MAP: z
    .string()
    .optional()
    .transform((v) => {
      type Tier = "synesis-pulse" | "synesis-core" | "synesis-horizon";
      const s = (v ?? "").trim();
      if (!s) return {} as Record<string, Tier>;
      try {
        const o = JSON.parse(s) as Record<string, unknown>;
        const out: Record<string, Tier> = {};
        const valid = new Set<Tier>(["synesis-pulse", "synesis-core", "synesis-horizon"]);
        for (const [k, val] of Object.entries(o)) {
          if (typeof val === "string" && valid.has(val as Tier)) {
            out[k] = val as Tier;
          }
        }
        return out;
      } catch {
        return {} as Record<string, Tier>;
      }
    }),
  SYNESIS_RELAY_JITTER_BUFFER_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_SORTED_TOOLS_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_TOOL_SCHEMA_PRUNING_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_TOOL_SCHEMA_PRUNING_MAX_OVERRIDE: z.coerce.number().default(0),
  SYNESIS_RELAY_OPENCLAW_PROFILE_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_OPENCLAW_MCP_ALLOWLIST_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_OPENCLAW_STRICT_GOVERNANCE_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_OPENCLAW_TOOL_SCHEMA_CAP: z.coerce.number().default(8),

  // Trust / injection scan
  SYNESIS_RELAY_TRUST_PACKET_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_INJECTION_SCAN_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_INJECTION_SCAN_ACTION: z
    .enum(["log", "reduce", "block"])
    .default("log"),
  SYNESIS_RELAY_SECURITY_INGEST_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_INJECTION_SCORER_URL: z.string().default(""),
  SYNESIS_INJECTION_SCORER_TOKEN: z.string().default(""),
  SYNESIS_INJECTION_SCORER_MODEL: z
    .string()
    .default("meta-llama/Llama-Prompt-Guard-2-86M"),
  SYNESIS_INJECTION_SCORER_THRESHOLD: z.coerce.number().min(0).max(1).default(0.8),
  SYNESIS_INJECTION_SCORER_TIMEOUT_MS: z.coerce.number().int().min(50).max(10_000).default(1_000),

  // OTEL tracing
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().default(""),
  OTEL_SERVICE_NAME: z.string().default("synesis-yarn-ts"),
  SYNESIS_RELAY_OTEL_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),

  // Stream admission (global per-pod concurrency + overflow queue)
  SYNESIS_RELAY_MAX_CONCURRENT_STREAMS: z.coerce.number().default(50),
  SYNESIS_RELAY_STREAM_QUEUE_MAX_DEPTH: z.coerce.number().default(100),
  SYNESIS_RELAY_STREAM_QUEUE_WAIT_TIMEOUT_MS: z.coerce.number().default(30_000),
  SYNESIS_RELAY_SSE_HEARTBEAT_INTERVAL_MS: z.coerce.number().default(15_000),
  SYNESIS_RELAY_SSE_LONG_WAIT_EVENT_MS: z.coerce.number().default(45_000),
  SYNESIS_RELAY_SSE_STREAM_HARD_TIMEOUT_MS: z.coerce.number().default(180_000),
  SYNESIS_RELAY_UPSTREAM_RETRY_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_UPSTREAM_RETRY_MAX_ATTEMPTS: z.coerce.number().default(2),
  SYNESIS_RELAY_UPSTREAM_RETRY_BASE_DELAY_MS: z.coerce.number().default(250),
  SYNESIS_RELAY_UPSTREAM_RETRY_MAX_DELAY_MS: z.coerce.number().default(2_000),
  SYNESIS_RELAY_UPSTREAM_RETRY_JITTER_MS: z.coerce.number().default(125),

  // Reliability hardening (Phase 11)
  SYNESIS_RELAY_AUTH_POOL_MAX: z.coerce.number().default(5),
  SYNESIS_RELAY_MCP_PROXY_TIMEOUT_MS: z.coerce.number().default(30_000),
  SYNESIS_RELAY_COMPACTION_FALLBACK_MAX_CHARS: z.coerce.number().default(8000),
  SYNESIS_RELAY_DIAGNOSTIC_PERSISTENCE_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_DIAGNOSTIC_REDIS_TTL_S: z.coerce.number().default(86400),
  SYNESIS_RELAY_MCP_TOOL_TIMEOUT_MS: z.coerce.number().default(60_000),
  SYNESIS_RELAY_MCP_TOOL_MAX_CONCURRENT_PER_CALLER: z.coerce.number().default(4),
  SYNESIS_RELAY_MCP_TOOL_MAX_CONCURRENT_GLOBAL: z.coerce.number().default(100),

  // Sensemaking — future-backward exploration engine (Phase 10)
  SYNESIS_RELAY_SENSEMAKING_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  // Safe default: run classification/stats without mutating prompt blocks.
  SYNESIS_RELAY_SENSEMAKING_PROMPT_BLOCK_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_SENSEMAKING_HARD_STOP_ONLY: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_SENSEMAKING_GAP_THRESHOLD: z.coerce.number().default(0.5),

  // Worker thread pool (Phase 16) — offload CPU-bound enrichment to separate cores
  SYNESIS_RELAY_WORKER_POOL_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_WORKER_POOL_SIZE: z.coerce.number().default(0),
  SYNESIS_RELAY_WORKER_TASK_TIMEOUT_MS: z.coerce.number().default(5000),

  // Pattern recall — compositional pattern library (Phase 19)
  SYNESIS_RELAY_PATTERN_RECALL_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_PATTERN_USAGE_FEEDBACK_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),

  // Tool call collapsing (Synesis batch tools; opt-in client + /v1/coder/tool-collapse/plan)
  SYNESIS_RELAY_TOOL_COLLAPSE_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_TOOL_COLLAPSE_REWRITE_NON_STREAM: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_TOOL_COLLAPSE_SHELL_ALLOWLIST: z
    .string()
    .default(
      "^npm test$|^pnpm test$|^yarn test$|^pytest\\s|^go test\\s|^cargo test\\s|^cargo check\\s|^cargo clippy\\s|^cargo fmt\\s|^npm run build$|^pnpm build$|^yarn build$|^go build\\s|^cargo build\\s|^npm run lint$|^pnpm lint$|^yarn lint$|^ruff check\\s|^npm run format$|^pnpm format$|^yarn format$|^ruff format\\s",
    ),

  // Dedupe layer (exact + segment semantic + response cache; runs before linear collapse when enabled)
  SYNESIS_RELAY_DEDUPE_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() === "true"),
  SYNESIS_RELAY_DEDUPE_CACHE_MAX: z.coerce.number().default(512),
  SYNESIS_RELAY_DEDUPE_MAX_SEARCH_QUERY_CHARS: z.coerce.number().default(4096),

  // Response dedupe: wrap identical tool results with compact stubs (wired into main pipeline)
  SYNESIS_RELAY_RESPONSE_DEDUPE_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  // Historical content normalization (timestamps, paths, tool IDs in old messages)
  SYNESIS_RELAY_HISTORICAL_NORMALIZE_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),

  // Tool prefix cache (LRU tool results after collapse; wraps executor only)
  SYNESIS_RELAY_TOOL_PREFIX_CACHE_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() === "true"),
  SYNESIS_RELAY_TOOL_PREFIX_CACHE_MAX_ENTRIES: z.coerce.number().default(512),
  SYNESIS_RELAY_TOOL_PREFIX_CACHE_MAX_ENTRY_BYTES: z.coerce.number().default(262_144),

  // Debug / trace
  SYNESIS_RELAY_DEBUG_PROTOCOL: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_ENVELOPE_UNWRAP_LOG_SAMPLE_RATE: z.coerce.number().default(0.1).transform((v) => {
    if (!Number.isFinite(v)) return 0.1;
    return Math.min(1, Math.max(0, v));
  }),
  SYNESIS_RELAY_TRANSCRIPT_TRANSFORM_LOG_SAMPLE_RATE: z.coerce.number().default(0.05).transform((v) => {
    if (!Number.isFinite(v)) return 0.05;
    return Math.min(1, Math.max(0, v));
  }),
  // Single request-forensics mode knob:
  // "lightweight" (default): size + prefix-stability metrics, no payload capture.
  // "full": additionally captures payload preview. "off": disabled.
  SYNESIS_RELAY_REQUEST_FORENSICS_MODE: z
    .string()
    .optional()
    .transform((v) => {
      const val = (v ?? "lightweight").toLowerCase();
      if (val === "full" || val === "off") return val;
      return "lightweight" as const;
    }),
  SYNESIS_RELAY_REQUEST_FORENSICS_MAX_PREVIEW_CHARS: z.coerce.number().default(4000),

  // Session execution context — project_root / shell_cwd in WORKING_FRAME
  SYNESIS_RELAY_SESSION_PATH_HINTS_IN_WORKING_FRAME: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),

  // When true, clamp Read/Write/Edit/Update file_path to project_root/shell_cwd anchor across coder routes.
  SYNESIS_RELAY_FILE_TOOL_PROJECT_ROOT_ENFORCE: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  /** Enforce path sandbox boundaries — block file access outside project root + curated allowlist. */
  SYNESIS_RELAY_PATH_SANDBOX_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  /** Proportionality governance — detect when agent changes exceed user intent scope. */
  SYNESIS_RELAY_PROPORTIONALITY_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),

  // When true, block risky mkdir/cd duplicate-segment drift by rewriting Bash to a safe error command.
  SYNESIS_RELAY_BASH_PATH_DRIFT_BLOCK_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),

  // Git-first policy mode for prompts and guarded git MCP tools.
  SYNESIS_RELAY_GIT_POLICY_MODE: z
    .enum(["off", "advisory", "enforced"])
    .default("advisory"),

  // Extended memory — structural index, memory tools, hierarchical summaries, chunked eval
  SYNESIS_RELAY_STRUCTURAL_INDEX_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_STRUCTURAL_INDEX_TOKEN_BUDGET: z.coerce.number().default(1536),
  SYNESIS_RELAY_MEMORY_TOOLS_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  SYNESIS_RELAY_MEMORY_STORE_MAX_ENTRIES: z.coerce.number().default(200),
  SYNESIS_RELAY_CHUNKED_EVAL_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),
  SYNESIS_RELAY_GO_DOC_REPOMAP_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "false").toLowerCase() === "true"),

  /** Terminal interception: ANSI/\\r/repeat shaping for MCP runners and sandbox (default on). */
  SYNESIS_RELAY_TERMINAL_SHAPING_ENABLED: z
    .string()
    .optional()
    .transform((v) => (v ?? "true").toLowerCase() !== "false"),
  /** ACP Bash: max wall-clock wait for waitForExit (local editor terminal). */
  SYNESIS_RELAY_ACP_BASH_TIMEOUT_MS: z.coerce.number().default(600_000),
});

export type AppConfig = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  // Keep existing deployments working. An explicit Relay value (even empty) wins.
  const normalized: NodeJS.ProcessEnv = {};
  for (const key of Object.keys(EnvSchema.shape)) {
    normalized[key] = key.startsWith("SYNESIS_RELAY_")
      ? relayEnv(key.slice("SYNESIS_RELAY_".length), env)
      : env[key];
  }
  const config = EnvSchema.parse(normalized);
  validatePatPepperRequirement({
    patValidationEnabled: Boolean(config.SYNESIS_RELAY_ADMIN_DB_URL.trim()),
    pepper: config.SYNESIS_PAT_PEPPER,
    requirePatPepper: config.SYNESIS_REQUIRE_PAT_PEPPER,
    serviceName: "synesis-yarn-ts",
  });
  return config;
}
