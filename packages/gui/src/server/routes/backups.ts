import type { FastifyInstance } from "fastify";
import { requireAuth } from "../hooks/requireAuth.js";
import { getSyncUrl } from "../lib/syncUrl.js";

const FETCH_TIMEOUT = 30 * 1000;

function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const id = setTimeout(() => { controller.abort(); }, FETCH_TIMEOUT);
  return fetch(url, { ...init, signal: controller.signal }).finally(() => { clearTimeout(id); });
}

export function backupRoutes(app: FastifyInstance): void {
  app.get("/api/backups", { preHandler: requireAuth }, async (_req, reply) => {
    const base = await getSyncUrl();
    const url = `${base}/backups`;
    try {
      const res = await fetchWithTimeout(url);
      const text = await res.text();
      try {
        const body = JSON.parse(text) as unknown;
        return await reply.code(res.status).send(body);
      } catch {
        app.log.error({ url, status: res.status, body: text.slice(0, 500) }, "Backups proxy: non-JSON response from sync service");
        return await reply.code(502).send({ error: `Sync service returned non-JSON (status ${String(res.status)})` });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      app.log.error({ url, err: error }, `Backups proxy: fetch failed: ${message}`);
      return await reply.code(503).send({ error: `Sync service is unavailable: ${message}` });
    }
  });
}
