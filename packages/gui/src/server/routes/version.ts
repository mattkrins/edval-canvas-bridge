import type { FastifyInstance } from "fastify";
import { requireAuth } from "../hooks/requireAuth.js";

const VERSION_SOURCE_URL = "https://raw.githubusercontent.com/mattkrins/edval-canvas-bridge/main/package.json";
const FETCH_TIMEOUT = 15 * 1000;

function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => { controller.abort(); }, FETCH_TIMEOUT);
  return fetch(url, { ...init, signal: controller.signal }).finally(() => { clearTimeout(timeoutId); });
}

export function versionRoutes(app: FastifyInstance): void {
  app.get("/api/version", { preHandler: requireAuth }, async (_req, reply) => {
    try {
      const res = await fetchWithTimeout(VERSION_SOURCE_URL);
      if (!res.ok) {
        app.log.warn({ status: res.status, url: VERSION_SOURCE_URL }, "Failed to fetch latest GitHub version");
        return await reply.code(503).send({ error: "Version service is unavailable" });
      }

      const data = (await res.json()) as { version?: unknown };
      if (typeof data.version !== "string" || !data.version.trim()) {
        app.log.warn({ url: VERSION_SOURCE_URL, payload: data }, "GitHub package.json missing version");
        return await reply.code(502).send({ error: "Version service returned invalid data" });
      }

      return await reply.send({ version: data.version });
    } catch (error) {
      app.log.error({ err: error, url: VERSION_SOURCE_URL }, "Unable to fetch latest GitHub version");
      return await reply.code(503).send({ error: "Version service is unavailable" });
    }
  });
}
