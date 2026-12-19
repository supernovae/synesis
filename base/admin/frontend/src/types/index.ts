export interface User {
  username: string;
  role: "admin" | "platform_admin" | "org_admin" | "readonly" | "user";
  user_id?: string;
  org_id?: string;
  org_name?: string;
  org_roles?: string[];
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: User;
}

export interface OidcConfig {
  enabled: boolean;
  issuer?: string;
  client_id?: string;
  scopes?: string;
}

export interface PersonalAccessToken {
  id: string;
  name: string;
  token_prefix: string;
  role: string;
  scopes: string[];
  created_at: string;
  expires_at: string | null;
  last_used_at: string | null;
  revoked: boolean;
}

export interface TokenCreated {
  id: string;
  name: string;
  token: string;
  token_prefix: string;
  role: string;
  scopes: string[];
  expires_at: string | null;
}

export interface AccountUsageSummary {
  source: "chat" | "coder" | "total" | string;
  requests: number;
  tokens_in: number;
  tokens_out: number;
  total_tokens: number;
  tokens_cached: number;
  tokens_cache_write: number;
  price_usd: number;
  no_cache_price_usd: number;
  cache_discount_usd: number;
  avg_latency_ms: number;
  error_count: number;
}

export interface AccountUsageSeriesEntry {
  bucket: string;
  chat_requests: number;
  coder_requests: number;
  requests: number;
  tokens_in: number;
  tokens_out: number;
  total_tokens: number;
  tokens_cached: number;
  tokens_cache_write: number;
  price_usd: number;
  no_cache_price_usd: number;
  cache_discount_usd: number;
  avg_latency_ms: number;
  error_count: number;
}

export interface AccountUsageKeySummary {
  key_id: string;
  key_name: string;
  key_prefix: string;
  auth_method: string;
  chat_requests: number;
  coder_requests: number;
  requests: number;
  tokens_in: number;
  tokens_out: number;
  total_tokens: number;
  tokens_cached: number;
  tokens_cache_write: number;
  price_usd: number;
  no_cache_price_usd: number;
  cache_discount_usd: number;
  avg_latency_ms: number;
  error_count: number;
}

export interface AccountUsageDashboard {
  period_hours: number;
  summary: {
    chat: AccountUsageSummary;
    coder: AccountUsageSummary;
    total: AccountUsageSummary;
  };
  series: AccountUsageSeriesEntry[];
  by_key: AccountUsageKeySummary[];
  price_basis: string;
}

export interface ServiceStatus {
  name: string;
  status: "ok" | "error" | "degraded";
  status_code: number | null;
  error: string | null;
  latency_ms?: number;
  category?: "infrastructure" | "model";
}

export interface ServiceHealthSnapshot {
  services: ServiceStatus[];
  captured_at_epoch: number;
  stale: boolean;
  refreshing: boolean;
}

export interface DashboardSummary {
  services: ServiceStatus[];
  metrics: {
    total_requests: number;
    error_rate: number;
    avg_latency_ms: number;
    cache_hit_rate: number;
    active_models: number;
    traces_24h: number;
    /** @deprecated use pipeline_usage_estimated_spend_24h_usd */
    trace_estimated_spend_24h_usd: number;
    /** planner-ts pipeline metering (planner_usage_log), estimated, 24h */
    pipeline_usage_estimated_spend_24h_usd?: number;
    /** Relay IDE (yarn_usage_log), 24h */
    yarn_usage_estimated_spend_24h_usd?: number;
    /** Pipeline + Relay estimated, 24h */
    platform_usage_estimated_spend_24h_usd?: number;
  };
  /** Monthly fixed infra estimate from model_costs — not usage spend */
  monthly_fixed_cost_estimate: {
    period: string;
    total_usd: number;
    by_role: Record<string, number>;
  };
}

export interface ModelEntry {
  [key: string]: unknown;
  role: string;
  model_name: string;
  served_name: string;
  endpoint: string;
  status: "healthy" | "degraded" | "offline";
  description: string;
}

export interface ModelDeployment {
  id: number | null;
  environment: string;
  role: string;
  model: string;
  endpoint: string;
  served_name: string;
  status: string;
  profile: string;
  provider: string;
  source: string;
  api_key_env: string;
  route_params: Record<string, unknown> | null;
  is_active: boolean;
  assigned: boolean;
  description: string;
  notes: string;
  gpu_config: Record<string, unknown> | null;
  route_model_id: string | null;
  fallbacks: string[] | null;
  adapter_hint: string | null;
  updated_at: string | null;
}

export interface ProviderInfo {
  key: string;
  label: string;
  route_prefix: string;
  api_key_env: string;
  needs_endpoint: boolean;
  placeholder: string;
  is_local: boolean;
  supports_discovery: boolean;
  /** Effective default OpenAI-compatible base URL (DB override or catalog default). */
  default_endpoint?: string | undefined;
  /** Present on custom providers merged into GET /providers/catalog */
  is_custom?: boolean;
  /** From GET /provider-governance: whether cluster secret contains api_key_env (null = no key required). */
  api_key_configured?: boolean | null | undefined;
}

export interface DiscoveredModel {
  id: string;
  name: string;
  context_window: number | null;
  max_output_tokens: number | null;
  supports_streaming: boolean;
  supports_tools: boolean;
  pricing_input_per_million: number | null;
  pricing_output_per_million: number | null;
}

export interface DiscoveryResult {
  provider: string;
  models: DiscoveredModel[];
  error: string | null;
  cached: boolean;
  count: number;
}

export interface ProviderDefaults {
  max_tokens: number;
  temperature: number;
  supports_streaming: boolean;
  supports_tools: boolean;
  context_window: number | null;
  notes: string;
}

export interface ModelValidation {
  valid: boolean;
  reason?: string;
  suggestion?: string;
}

export interface RoleInfo {
  key: string;
  served_name: string;
  description: string;
}

export interface ProviderConsumerRestartStatus {
  deployment: string;
  namespace: string;
  restart_trigger_epoch: number | null;
  restart_trigger_at: string | null;
  generation: number;
  observed_generation: number;
  rollout_observed: boolean;
  desired_replicas: number;
  updated_replicas: number;
  ready_replicas: number;
  available_replicas: number;
}

export interface ProviderConsumersRestartStatus {
  consumers: ProviderConsumerRestartStatus[];
}

export interface ProviderConfig {
  id: number;
  provider_key: string;
  enabled: boolean;
  default_max_tokens: number;
  default_temperature: number;
  allowed_roles: string[] | null;
  policies: Record<string, unknown> | null;
  notes: string;
  updated_at: string | null;
  /** Stored override only; empty means use catalog default for built-ins. */
  default_endpoint?: string | null;
  /** From Postgres; null means inherit static catalog (built-ins) or top-level custom fields. */
  api_key_env?: string | null;
  route_prefix?: string | null;
}

export interface ProviderConfigInfo extends ProviderInfo {
  is_custom: boolean;
  config: ProviderConfig | null;
  enabled: boolean;
  default_max_tokens: number;
  default_temperature: number;
  allowed_roles: string[] | null;
  policies: Record<string, unknown> | null;
  notes: string;
  config_updated_at: string | null;
}

/** Full payload from GET /api/v1/provider-governance (admin SPA canonical provider read). */
export interface ProviderGovernanceResponse {
  providers: ProviderConfigInfo[];
  roles: RoleInfo[];
  provider_secret_keys: ProviderSecretKeyRow[];
}

export interface ProviderSecretKeyRow {
  name: string;
  configured: boolean;
  /** Display label from catalog or custom provider */
  provider?: string;
}

// ServingEndpointEntry and ServingHealthCheck removed — serving is now a
// read-only view derived from ModelDeployment (Model Registry).

export interface RoleHistoryEntry {
  id: number;
  role: string;
  provider: string;
  model: string;
  endpoint: string;
  input_per_million: number;
  output_per_million: number;
  activated_at: string | null;
  deactivated_at: string | null;
}

export interface PromptProfile {
  id: number;
  name: string;
  service: "yarn" | "planner";
  description: string;
  content: string;
  content_hash: string;
  enabled: boolean;
  created_by: string;
  updated_by: string;
  created_at: string | null;
  updated_at: string | null;
}

export interface PromptAssignment {
  id: number;
  service: "yarn" | "planner";
  target_type: "default" | "tier" | "role" | "model_family" | "chat_profile" | "node";
  target_value: string;
  profile_id: number;
  enabled: boolean;
  updated_by: string;
  updated_at: string | null;
}

export interface RolePerformance {
  role: string;
  request_count: number;
  avg_latency_ms: number;
  p95_latency_ms: number;
  total_tokens: number;
  total_prompt_tokens?: number;
  total_cached_prompt_tokens?: number;
  cache_hit_rate?: number;
  total_price_usd: number;
  total_provider_actual_cost_usd?: number;
  registry_model: string;
  registry_provider: string;
  served_name: string;
  assigned: boolean;
}

export interface ActiveCostEntry {
  [key: string]: unknown;
  role: string;
  model: string;
  profile: string;
  source: string;
  provider: string;
  input_per_million: number;
  /** When set, used for cached prompt tokens; otherwise ~10% of input rate (server default). */
  input_cached_per_million?: number | null;
  /** When set, Coder cost estimates bill cache-creation (write) tokens at this rate (USD per 1M). */
  input_cache_write_per_million?: number | null;
  output_per_million: number;
  monthly_fixed_cost: number;
  cost_formula: string;
  notes: string;
  pricing_source: "manual" | "legacy" | "bundled" | "infra_calc" | "fallback_base" | "unknown";
}

export interface InfraInstanceType {
  cloud: string;
  instance_type: string;
  label: string;
  gpu_model: string;
  gpu_count: number;
  on_demand_hourly: number;
  estimated_tokens_per_hour: number;
}

export interface InfraCostConfig {
  role: string;
  cloud: string;
  instance_type: string;
  gpu_model: string;
  gpu_count: number;
  hourly_rate: number;
  tokens_per_hour: number;
  input_per_million: number;
  output_per_million: number;
  notes: string;
  updated_at: string | null;
}

export interface ModelCost {
  [key: string]: unknown;
  role: string;
  model: string;
  profile: string;
  source: string;
  /** When present (e.g. active rows), preferred over source for display */
  provider?: string;
  input_per_million: number;
  input_cached_per_million?: number | null;
  input_cache_write_per_million?: number | null;
  output_per_million: number;
  monthly_fixed_cost: number;
  cost_formula: string;
  notes: string;
  pricing_source?: ActiveCostEntry["pricing_source"];
}

export interface ModelCostByModel {
  model: string;
  prompt_tokens: number;
  completion_tokens: number;
  cached_prompt_tokens?: number;
  total_tokens: number;
  requests: number;
  cost_usd: number;
}

export interface UsageAuditBreakdown {
  tokens_uncached_input: number;
  tokens_cache_read: number;
  tokens_cache_write: number;
  tokens_output: number;
  input_price_usd: number;
  cache_read_price_usd: number;
  cache_write_price_usd: number;
  output_price_usd: number;
  no_cache_price_usd: number;
  cache_discount_usd: number;
  cache_hit_rate: number;
}

export interface UsageAuditRequest {
  source: "chat" | "coder";
  request_id: string;
  trace_id: string;
  created_at: string;
  timestamp: number;
  model: string;
  provider: string;
  status: "ok" | "error" | string;
  has_error: boolean;
  latency_ms: number;
  tokens_in: number;
  tokens_out: number;
  tokens_cached: number;
  tokens_saved_by_reduction?: number;
  tool_calls_count?: number;
  finish_reason?: string;
  total_tokens: number;
  price_usd: number;
  pricing_source: string;
  auth_method: string;
  key_id: string;
  key_name: string;
  key_prefix: string;
  billing_breakdown: UsageAuditBreakdown;
  privacy_mode: string;
  redaction_status: string;
  training_allowed: boolean;
  raw_text_visible: boolean;
}

export interface UsageAuditResponse {
  since_hours: number;
  total: number;
  offset: number;
  limit: number;
  requests: UsageAuditRequest[];
}

export interface CorpusStats {
  collection: string;
  total_chunks: number;
  total_documents: number;
  total_sources: number;
  domains_covered: number;
  total_graph_nodes?: number;
  malformed_graph_nodes?: number;
  /** Last schema generation reported by indexer / admin reset (0 = none yet). */
  schema_version: number;
  /** Code default (or SYNESIS_EXPECTED_GRAPH_SCHEMA_VERSION); same source as /ingestion/schema-sync. */
  expected_schema_version: number;
  schema_upgrade_pending: boolean;
  degraded?: boolean;
  warnings?: Array<{ component: string; operation: string; message: string }>;
}

export interface DomainScorecard {
  domain: string;
  display_name?: string;
  scope?: string;
  pack_id?: string;
  language?: string;
  source?: string;
  path: string;
  health: "strong" | "adequate" | "weak" | "empty";
  chunk_count?: number;
  doc_count?: number;
  freshness_pct?: number;
  inventory: {
    total_chunks: number;
    total_documents: number;
    total_sources?: number;
    total_nodes?: number;
  };
  coverage: {
    hit_rate: number;
    mean_mrr: number;
  };
  dead_weight: {
    unretrieved_documents: number;
  };
  quality_score?: number | null;
  trust_score?: number | null;
  freshness_score?: number | null;
  node_count?: number;
  embedding_count?: number;
  embedding_coverage?: number;
  edge_count?: number;
  example_count?: number;
  context_card_count?: number;
  pack_card_count?: number;
  anti_pattern_count?: number;
  constraint_count?: number;
  external_ref_count?: number;
  node_kind_counts?: Record<string, number>;
  edge_type_counts?: Record<string, number>;
}

export interface QualitySummary {
  strong: number;
  adequate: number;
  weak: number;
  empty: number;
  scorecards: DomainScorecard[];
  source?: string;
  degraded?: boolean;
  warnings?: Array<{ component: string; operation: string; message: string }>;
}

export interface TaxonomyDomain {
  [key: string]: unknown;
  key: string;
  path: string;
  complexity: number;
  persona: string;
  children?: TaxonomyDomain[];
  required_elements?: string[];
  depth_instructions?: string;
  output_style_guidance?: string;
  calibration_guidance?: string;
}

export interface PipelineMetrics {
  [key: string]: unknown;
  node: string;
  avg_confidence: number;
  avg_duration_ms: number;
  call_count: number;
}

export interface CriticStats {
  total_evaluations: number;
  approval_rate: number;
  rejection_rate: number;
  avg_score: number;
  blocking_issues: number;
}

export interface CriticDetailed {
  period_days: number;
  total_evaluated: number;
  approved: number;
  rejected: number;
  approval_rate: number;
  avg_scores: Record<string, number>;
  score_distribution: Array<{ bucket: string; count: number }>;
  top_failure_modes: Array<{ mode: string; count: number }>;
  rejection_reasons: Array<{
    trace_id: string;
    query_snippet: string;
    failure_modes: string[];
    score: number;
  }>;
}

export interface McpTool {
  [key: string]: unknown;
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  call_count?: number;
  avg_latency_ms?: number;
}

export interface FeedbackEntry {
  [key: string]: unknown;
  id: string;
  source: "planner" | "openwebui";
  message_id: string;
  run_id: string;
  vote: "up" | "down" | "";
  user_id: string;
  model: string;
  message_snippet: string;
  response_snippet: string;
  timestamp: string;
  trace_href?: string | null;
  feedback_type?: string;
  reason?: string;
  user_comment?: string;
  tags?: string[];
  review_status?: "pending" | "reviewed" | "closed";
  internal_note?: string;
  updated_by?: string;
  owui_id?: string;
  chat_id?: string;
  classification_reasons?: string[];
  task_size?: string;
}

export interface KnowledgeGap {
  [key: string]: unknown;
  chunk_id: string;
  query: string;
  task_description: string;
  max_score: number;
  platform_context: string;
  timestamp: string;
  language: string;
  status?: "open" | "resolved" | "reopened";
  resolved_by?: string;
  resolution_note?: string;
  resolved_at?: number;
  web_search_fallback?: boolean;
}

export interface CuratorProposal {
  id: string;
  domain: string;
  path: string;
  source_name: string;
  handler: string;
  url: string;
  quality_score: number;
  rationale: string;
  status: "pending" | "approved" | "rejected";
}

export interface FailureRecord {
  [key: string]: unknown;
  failure_id: string;
  code: string;
  error_output: string;
  exit_code: number;
  error_type: string;
  language: string;
  task_description: string;
  resolution: string;
  timestamp: string;
}

export interface PrefixCacheServiceMetrics {
  hit_rate: number;
  cached_prompt_tokens: number;
  cache_write_tokens?: number;
  total_prompt_tokens: number;
  mode?: string;
  requests: number;
  /** Cumulative estimated LLM cost (USD) from telemetry counters */
  estimated_cost_usd?: number;
  /** Rough proxy: fraction of cost attributed to cached prompt tokens */
  estimated_savings_usd: number;
  /** Relay-only: optimization pipeline stats from /health/telemetry */
  optimizations?: {
    transcriptPruning?: Record<string, number>;
    /** Full toolResultReduction stats blob (counters + nested maps) */
    toolResultReduction?: Record<string, unknown>;
    validationNormalization?: Record<string, unknown>;
    featureFlags?: Record<string, boolean>;
  };
}

export interface CacheMetrics {
  planner?: PrefixCacheServiceMetrics;
  yarn?: PrefixCacheServiceMetrics;
  redis?: {
    status: string;
    configured?: boolean;
    used_memory_human?: string;
    keyspace_hit_rate?: number;
    total_keys?: number;
  };
  sessions?: {
    planner?: {
      backend: string;
      count: number;
      checkpoints: number;
      total_history_entries?: number;
    };
    yarn?: {
      active: number;
      persisted: boolean;
      total_history_entries?: number;
      checkpointed_sessions?: number;
    };
  };
  hit_rate: number;
  exact_hits: number;
  semantic_hits: number;
  misses: number;
  evictions: number;
  entries: number;
}

export interface CacheHistorySnapshot {
  service: string;
  captured_at: string;
  prompt_tokens: number;
  cached_prompt_tokens: number;
  hit_rate: number;
  cache_mode: string;
  requests: number;
  estimated_savings_usd: number;
}

export interface TokenEconomicsEventPreview {
  created_at: string | null;
  event_kind?: string;
  session_key: string;
  request_id: string | null;
  cache_outcome?: string;
  recommendation?: string;
  strategy?: string;
  cache_hit_pct?: number;
  warnings?: string[];
  action?: string;
  compaction_mode?: string;
  provider?: string;
  provider_cache_strategy?: string;
  allow_explicit_cache_markers?: boolean;
  reasons?: string[];
}

export interface TokenEconomicsObservability {
  since_hours: number;
  scope: string;
  limit: number;
  inspected_events: number;
  counts_by_event_kind: Record<string, number>;
  token_economics: {
    request_observation_count: number;
    warning_event_count: number;
    avg_cache_hit_pct: number;
    cache_outcomes: Record<string, number>;
    recommendations: Record<string, number>;
    strategies: Record<string, number>;
    warnings: Record<string, number>;
    premium_write_without_read_count: number;
    compaction_savings_unproven_count: number;
    telemetry_missing_count: number;
    latest: TokenEconomicsEventPreview[];
  };
  cache_policy: {
    decision_count: number;
    actions: Record<string, number>;
    compaction_modes: Record<string, number>;
    reasons: Record<string, number>;
    providers: Record<string, number>;
    provider_strategies: Record<string, number>;
    cache_unavailable_count: number;
    retry_loop_risk_count: number;
    premium_write_suppressed_count: number;
    explicit_marker_disabled_count: number;
    latest: TokenEconomicsEventPreview[];
  };
}

export interface CacheCanaryFailure {
  id: string;
  failures: string[];
}

export interface CacheCanarySummary {
  passed: boolean;
  total: number;
  failed: number;
  skipped: number;
  failures: CacheCanaryFailure[];
}

export interface CacheCanaryAlert {
  severity: "info" | "warning" | "error";
  code: string;
  message: string;
  provider_id?: string;
  count?: number;
}

export interface CacheCanaryOfflineResult {
  id: string;
  display_name: string;
  passed: boolean;
  failures: string[];
  marker_backend: string;
  provider_strategy: string;
  cache_hint_strategy: string;
  prefix_stable_bytes: number;
}

export interface CacheCanaryLiveResult {
  id: string;
  display_name: string;
  status: "passed" | "failed" | "skipped" | string;
  reason: string | null;
  failures: string[];
  warnings: string[];
  http_statuses: number[];
  prompt_tokens: number;
  cached_prompt_tokens: number;
  cache_creation_tokens: number;
  cache_hit_pct: number;
  recommendation: string;
}

export interface CacheCanaryReportObservability {
  configured: boolean;
  present: boolean;
  stale: boolean;
  path: string | null;
  generated_at: string | null;
  modified_at: string | null;
  mode: string;
  summary: CacheCanarySummary;
  results: CacheCanaryOfflineResult[];
  live_summary: CacheCanarySummary;
  live_results: CacheCanaryLiveResult[];
  alerts: CacheCanaryAlert[];
}

export interface UserRuntimePreferences {
  loopBreakMode: "standard" | "assertive" | "hands_off";
  cachePolicyBias: "auto" | "cache_first" | "balanced" | "efficiency_first";
  synesisMemoryMode: "off" | "observe" | "adapt" | "strict";
  allowAggressiveCompactionWithoutCacheHits: boolean;
  maxToolLoopSoftFails: number | null;
  updatedAt: number;
}

export interface UserRuntimePreferencesResponse {
  preferences: UserRuntimePreferences;
  options: {
    loopBreakMode: string[];
    cachePolicyBias: string[];
    synesisMemoryMode: string[];
    maxToolLoopSoftFails: { min: number; max: number; nullable: boolean };
  };
}

export interface CircuitBreakerState {
  name: string;
  state: "closed" | "open" | "half_open";
  trips: number;
  last_trip: string | null;
  category?: "llm" | "web_search" | "infrastructure";
  remediation?: string | null;
  retry_total?: number;
  fallback_total?: number;
}

export interface BenchmarkResults {
  aggregate: Record<string, number>;
  per_query: Array<Record<string, number>>;
  timestamp?: string;
}

export interface RagEvalSuiteInfo {
  name: string;
  description?: string;
  path?: string;
  case_count: number;
  languages?: string[];
  topics?: string[];
  error?: string;
}

export interface RagEvalCaseResult {
  case_id: string;
  query: string;
  passed: boolean;
  score: number;
  source_only_score?: number | null;
  value_add_lift?: number | null;
  source_only_latency_ms?: number;
  latency_ms: number;
  checks: Record<string, boolean>;
  failures: string[];
  warnings: string[];
  counts: Record<string, number>;
  source_only_counts?: Record<string, number>;
  resolved_pack?: Record<string, unknown>;
  quality?: Record<string, number | null>;
  top_evidence?: Array<Record<string, unknown>>;
  training_row?: Record<string, unknown>;
}

export interface RagEvalResult {
  run_id?: string;
  benchmark_type?: string;
  suite_name?: string;
  description?: string;
  aggregate: Record<string, number | string>;
  per_query: RagEvalCaseResult[];
  training_rows?: Array<Record<string, unknown>>;
  triggered_by?: string;
  started_at?: string | null;
  completed_at?: string | null;
}

export interface ConflictGroup {
  [key: string]: unknown;
  id: number;
  group_name: string;
  members: string[];
  default_pick: string;
  exclusion_map: Record<string, string[]>;
  source_query: string;
  source_run_id: string;
  status: "pending_review" | "approved" | "rejected";
  reviewer_note: string;
  discovered_at: string;
  reviewed_at: string;
}

// --- Ingestion Queue ---

export interface IngestionSource {
  id: number;
  name: string;
  handler: string;
  origin_type: string;
  authority: string;
  domain: string;
  config: Record<string, unknown> | null;
  tags: string[] | null;
  visibility_scope: string;
  org_id: string;
  tenant_id: string;
  acl_mode: string;
  acl_groups: string;
  status: string;
  item_count: number;
  pending_count: number;
  created_at: string | null;
}

/** Telemetry from the indexer after fetch (crawl breadth/depth for web_page, etc.). */
export interface IndexerIngestionStats {
  handler?: string;
  source_pages?: number;
  planned_max_pages?: number;
  planned_max_depth?: number;
  discovery?: string;
  max_depth_reached?: number;
}

export interface IngestionItem {
  id: number;
  source_id: number | null;
  uri: string;
  handler: string | null;
  title: string;
  domain: string;
  authority: string;
  origin_type: string;
  tags: string[] | null;
  priority: number;
  config: Record<string, unknown> | null;
  status: string;
  content_hash: string | null;
  chunk_count: number;
  error_message: string;
  graph_node_id: string;
  indexer_stats?: IndexerIngestionStats | null;
  retry_count: number;
  max_retries: number;
  queued_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string | null;
}

export interface IngestionRun {
  id: number;
  source_id: number | null;
  trigger: string;
  status: string;
  items_total: number;
  items_indexed: number;
  items_failed: number;
  started_at: string | null;
  completed_at: string | null;
}

export interface IngestionStats {
  total_sources: number;
  total_items: number;
  pending: number;
  running: number;
  indexed: number;
  failed: number;
  dead_letter?: number;
  staged_raw?: number;
  staged_norm?: number;
  enrich_queued?: number;
  total_chunks: number;
  staged_documents?: number;
  enrich_queue_pending?: number;
  semantic_contract_items?: number;
  semantic_chunks_enriched?: number;
  enrich_full_items?: number;
}

export interface StagedIngestionDocument {
  id: number;
  doc_key: string;
  canonical_uri: string;
  title: string;
  domain: string;
  authority: string;
  origin_type: string;
  tags: string[] | null;
  config_snapshot: Record<string, unknown> | null;
  raw_status: string;
  norm_status: string;
  enrich_status: string;
  norm_version: string;
  chunk_count: number;
  error_message: string;
  raw_s3_keys: Record<string, unknown> | null;
  norm_s3_md_key: string | null;
  norm_s3_meta_key: string | null;
  updated_at: string | null;
}

// --- Traces ---

export interface LLMCallRecord {
  model: string;
  node: string;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  /** Provider-reported cached prompt tokens when available (OpenAI details, Anthropic cache read, etc.). */
  cached_prompt_tokens?: number;
  /** Provider-reported cache creation (write) tokens when available. */
  cache_creation_tokens?: number;
  latency_ms: number;
  prompt_snippet: string;
  completion_snippet: string;
  prompt_full?: string;
  completion_full?: string;
  timestamp: number;
  actual_cost?: number;
  estimated_cost?: number;
  policy_source?: string;
  policy_rule_label?: string;
}

export interface SpanRecord {
  node_name: string;
  intent?: string;
  start_time: number;
  end_time: number;
  latency_ms: number;
  tokens_used: number;
  confidence: number;
  outcome: string;
  reasoning: string;
  llm_calls: LLMCallRecord[];
  metadata?: Record<string, unknown>;
}

export interface TraceSensemaking {
  domain_profile?: {
    domains: Array<{ key: string; weight: number }>;
    frameCoherence: string;
  };
  task_frame?: Record<string, unknown>;
  planner_confidence: number;
  clarification_triggered: boolean;
  clarification_question?: string;
  clarification_options?: string[];
  assumptions: string[];
  frame_coherence: string;
  assumption_tags_applied?: {
    assumption: number;
    estimate: number;
    clarified: number;
  };
}

export interface TraceClassification {
  difficulty: number;
  task_size: string;
  risk_score: number;
  effort_mode: string;
  model_tier: string;
  rag_mode: string;
  plan_required: boolean;
  show_assumptions: boolean;
  taxonomy_key: string;
  cynefin_domain?: "clear" | "complicated" | "complex" | "chaotic";
}

/** Relay / gateway rollup of provider usage.tokens when present on the trace payload. */
export interface TraceProviderTokens {
  prompt_tokens?: number;
  cached_prompt_tokens?: number;
  cache_creation_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  [key: string]: unknown;
}

export interface TraceRecord {
  trace_id: string;
  conversation_id?: string;
  parent_trace_id?: string;
  root_trace_id?: string;
  user_id: string;
  user_email?: string;
  org_id?: string;
  org_name?: string;
  query_snippet: string;
  timestamp: number;
  total_duration_ms: number;
  total_tokens: number;
  /** Raw provider token fields when the emitter stored `usage.tokens` on the trace. */
  tokens?: TraceProviderTokens;
  /** Prompt tokens as reported by the provider (detail API may enrich from `tokens`). */
  total_prompt_tokens_reported?: number | null;
  total_completion_tokens_reported?: number;
  /** Fraction of prompt_tokens that were cache hits (cached / prompt); null if prompt is 0. */
  prompt_cache_hit_ratio?: number | null;
  /** Sum of per-call cached prompt tokens when the provider returned them. */
  total_cached_prompt_tokens?: number;
  /** Sum of per-call cache creation (write) tokens when the provider returned them. */
  total_cache_creation_tokens?: number;
  estimated_cost_usd: number;
  actual_cost_usd?: number;
  difficulty: number;
  task_type: string;
  domain_tags: string[];
  is_code_task: boolean;
  has_error: boolean;
  iteration_count: number;
  spans: SpanRecord[];
  critic_scores: Record<string, unknown>;
  background_critic?: Record<string, unknown>;
  manual_critic?: Record<string, unknown>;
  evidence_summary: Record<string, unknown>;
  context_curation?: Record<string, unknown>;
  taxonomy: Record<string, unknown>;
  phase_timings?: Record<string, number>;
  trace_context?: {
    token_budget_total?: number;
    token_budget_remaining?: number;
    token_budget_consumed?: number;
    token_budget_state?: string;
    budget_exhausted?: boolean;
    failure_stage?: string;
    failure_type?: string;
    failure_reason?: string;
    [key: string]: unknown;
  };
  short_circuit_reason?: string;
  sensemaking?: TraceSensemaking;
  task_frame?: Record<string, unknown>;
  classification?: TraceClassification;
  streaming?: {
    mode: string;
    time_to_first_token_ms?: number;
  };
  decision_ledger?: unknown[];
  optimization_ledger?: {
    inputCharsOriginal?: number;
    inputCharsAfterReduction?: number;
    inputCharsAfterPruning?: number;
    inputCharsAfterDedup?: number;
    inputCharsAfterNormalization?: number;
    inputCharsFinal?: number;
    toolResultsOriginalChars?: number;
    toolResultsReducedChars?: number;
    responseDedupHits?: number;
    responseDedupMisses?: number;
    blockStoreHits?: number;
    blockStoreMisses?: number;
    contentDedupHits?: number;
    jitterLinesExtracted?: number;
    historicalNormReplacements?: number;
    toolIdRewrites?: number;
    prefixStableBytes?: number;
    upstreamCachedTokens?: number;
    estimatedTokensSaved?: number;
    pipelineLatencyMs?: number;
  };
}

export interface TraceStats {
  total_traces_24h: number;
  error_count_24h: number;
  error_rate: number;
  avg_duration_ms: number;
  avg_tokens: number;
  avg_cost_usd: number;
  total_cost_usd: number;
  traces_per_hour: number;
}

export type CapabilityMatrixMode = "enforced" | "shadow";
export type CapabilitySelectorType = "exact_model" | "model_path_prefix" | "family_prefix";

export interface CapabilityMatrixOverride {
  id: string;
  name: string;
  enabled: boolean;
  scope: string;
  scope_value: string;
  org_id: string;
  selector_type: CapabilitySelectorType;
  selector: string;
  priority: number;
  capabilities: Record<string, boolean>;
  updated_at: string | null;
}

export interface CapabilityMatrixEffective {
  version: number;
  mode: CapabilityMatrixMode;
  global_optimizations_enabled: boolean;
  source_policy_id: string | null;
  supported_capabilities: string[];
  overrides: CapabilityMatrixOverride[];
  etag?: string;
  total?: number;
}
