import {
  buildClaudeBootstrapTemplate,
  executeClaudeCompatCommand,
  resolveClaudeModelSelection,
} from "../claude-compat.js";
import {
  ClaudeBootstrapQuerySchema,
  ClaudeCommandExecuteRequestSchema,
  ClaudeModelResolutionQuerySchema,
  type ClaudeBootstrapQuery,
  type ClaudeCommandExecuteRequest,
  type ClaudeModelResolutionQuery,
} from "../schemas.js";
import type { SessionIdentity } from "../session/session-key.js";
import {
  requireRouteUser,
  userRateLimitHook,
  type PlatformRouteDependencies,
} from "./platform-route-support.js";

export function registerClaudeCompatRoutes(deps: PlatformRouteDependencies): void {
  const {
    app,
    config,
    tierRegistry,
    getSessionKey,
    getSessionState,
    forceCheckpoint,
    casSessionSave,
    recordSessionEvent,
  } = deps;

  app.get("/v1/claude/bootstrap", { onRequest: userRateLimitHook(deps, "claude") }, async (req, reply) => {
    const parsedQuery = ClaudeBootstrapQuerySchema.safeParse(req.query);
    if (!parsedQuery.success) {
      return reply.code(400).send({ error: { type: "invalid_request_error", message: parsedQuery.error.message } });
    }
    const query: ClaudeBootstrapQuery = parsedQuery.data;
    const template = buildClaudeBootstrapTemplate(query.preset);
    return {
      object: "claude_bootstrap",
      template,
    };
  });

  app.get("/v1/claude/model-resolution", { onRequest: userRateLimitHook(deps, "claude") }, async (req, reply) => {
    const parsedQuery = ClaudeModelResolutionQuerySchema.safeParse(req.query);
    if (!parsedQuery.success) {
      return reply.code(400).send({ error: { type: "invalid_request_error", message: parsedQuery.error.message } });
    }
    const query: ClaudeModelResolutionQuery = parsedQuery.data;
    try {
      return {
        object: "claude_model_resolution",
        resolution: resolveClaudeModelSelection(query.model, config.SYNESIS_RELAY_CLAUDE_TIER_MAP),
        available_models: tierRegistry.getAvailableModels().map((m) => m.id),
      };
    } catch (err) {
      app.log.error({ err, path: "/v1/claude/model-resolution" }, "claude model-resolution handler failed");
      return reply.code(500).send({
        error: {
          type: "internal_error",
          message: err instanceof Error ? err.message : "Model resolution failed",
        },
      });
    }
  });

  app.post("/v1/claude/commands/execute", { onRequest: userRateLimitHook(deps, "claude") }, async (req, reply) => {
    const user = requireRouteUser(req);
    const parsedBody = ClaudeCommandExecuteRequestSchema.safeParse(req.body);
    if (!parsedBody.success) {
      return reply.code(400).send({ error: { type: "invalid_request_error", message: parsedBody.error.message } });
    }
    const body: ClaudeCommandExecuteRequest = parsedBody.data;

    const clientKind = String((req.headers["x-synesis-client"] as string | undefined) ?? "claude-code");
    const conversationId = (body.conversation_id ?? body.session_id ?? "").trim();
    const identity: SessionIdentity = {
      userId: user.userId,
      orgId: user.orgId,
      conversationId,
      clientKind,
      displayName: user.displayName,
    };
    const sessionKey = await getSessionKey(identity);

    try {
      const normalizedCommand = body.command.trim().toLowerCase();
      let currentWorkPacket: Record<string, unknown> | null = null;

      if (normalizedCommand === "compact") {
        const state = await getSessionState(sessionKey, identity);
        const compacted = await forceCheckpoint(state);
        await casSessionSave(state);
        recordSessionEvent(
          state.record.sessionKey,
          state.record.userId,
          state.record.orgId,
          "compat_command_compact",
          "claude-command-api",
          compacted
            ? "Manual compaction requested via /v1/claude/commands/execute (compacting)"
            : "Manual compaction requested via /v1/claude/commands/execute (no-op)",
        );
      }

      if (["memory", "show_memory", "current_work_packet", "work_packet"].includes(normalizedCommand)) {
        const state = await getSessionState(sessionKey, identity);
        const rawPacket = state.record.metadata.current_work_packet;
        currentWorkPacket =
          rawPacket && typeof rawPacket === "object" && !Array.isArray(rawPacket)
            ? rawPacket as Record<string, unknown>
            : null;
      }

      if (["clear_memory", "clear_work_packet", "reset_memory"].includes(normalizedCommand)) {
        const state = await getSessionState(sessionKey, identity);
        const hadPacket = Boolean(state.record.metadata.current_work_packet);
        delete state.record.metadata.current_work_packet;
        await casSessionSave(state);
        recordSessionEvent(
          state.record.sessionKey,
          state.record.userId,
          state.record.orgId,
          "current_work_packet_cleared",
          "claude-command-api",
          hadPacket
            ? "Synesis durable work packet cleared via /v1/claude/commands/execute"
            : "Synesis durable work packet clear requested via /v1/claude/commands/execute (no packet present)",
          {
            conversationId,
            sessionKey,
            hadPacket,
          },
        );
      }

      const result = executeClaudeCompatCommand({
        tierMap: config.SYNESIS_RELAY_CLAUDE_TIER_MAP,
        availableModels: tierRegistry.getAvailableModels().map((m) => m.id),
        command: body.command,
        model: body.model,
        conversationId,
        sessionKey,
        currentWorkPacket,
      });
      return {
        object: "claude_command_result",
        ...result,
      };
    } catch (err) {
      app.log.error({ err, path: "/v1/claude/commands/execute" }, "claude command execute failed");
      return reply.code(500).send({
        error: {
          type: "internal_error",
          message: err instanceof Error ? err.message : "Claude command failed",
        },
      });
    }
  });

  app.get("/v1/adapter-packs", { onRequest: userRateLimitHook(deps, "catalog") }, async () => {
    return {
      catalog: deps.clientAdapterPacks.getCatalog(),
    };
  });
}
