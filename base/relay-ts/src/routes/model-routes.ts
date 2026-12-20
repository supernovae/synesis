import type { PlatformRouteDependencies } from "./platform-route-support.js";
import { userRateLimitHook } from "./platform-route-support.js";

export function registerModelRoutes(deps: PlatformRouteDependencies): void {
  const { app, tierRegistry } = deps;

  app.get("/v1", async () => ({
    status: "ok",
    service: "synesis-relay",
    version: "0.2.0",
    endpoints: ["/v1/models", "/v1/models/{model}", "/v1/chat/completions", "/v1/responses", "/v1/messages"],
  }));

  app.get("/v1/models", { onRequest: userRateLimitHook(deps, "catalog") }, async () => {
    return {
      object: "list",
      data: tierRegistry.getAvailableModels(),
    };
  });

  app.get("/v1/models/:model", { onRequest: userRateLimitHook(deps, "catalog") }, async (req, reply) => {
    const { model } = req.params as { model: string };
    const found = tierRegistry.getAvailableModels().find((entry) => entry.id === model);
    if (!found) {
      return reply.code(404).send({
        error: { type: "invalid_request_error", message: `Model '${model}' was not found.` },
      });
    }
    return found;
  });
}
