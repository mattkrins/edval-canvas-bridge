import type { FastifyInstance } from "fastify";
import { requireAuth } from "../hooks/requireAuth.js";
import { getSyncUrl } from "../lib/syncUrl.js";

const FETCH_TIMEOUT = 30 * 1000;

function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => { controller.abort(); }, FETCH_TIMEOUT);
  return fetch(url, { ...init, signal: controller.signal }).finally(() => { clearTimeout(id); });
}

export function logRoutes(app: FastifyInstance): void {
  app.get("/api/logs", { preHandler: requireAuth }, async (_req, reply) => {
    const base = await getSyncUrl();
    try {
      const res = await fetchWithTimeout(`${base}/logs`);
      return await reply.code(res.status).send(await res.json());
    } catch {
      return await reply.code(503).send({ error: "Sync service is unavailable" });
    }
  });

  app.get<{ Params: { id: string }; Querystring: Record<string, string> }>(
    "/api/logs/:id",
    { preHandler: requireAuth },
    async (req, reply) => {
      const base = await getSyncUrl();
      const { id } = req.params;
      const qs = new URLSearchParams(req.query).toString();
      try {
        const res = await fetchWithTimeout(`${base}/logs/${id}${qs ? `?${qs}` : ""}`);
        return await reply.code(res.status).send(await res.json());
      } catch {
        return await reply.code(503).send({ error: "Sync service is unavailable" });
      }
    }
  );
}
