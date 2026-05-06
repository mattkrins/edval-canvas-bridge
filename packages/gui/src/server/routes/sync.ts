import type { FastifyInstance } from "fastify";
import { Setting } from "../db/models/Settings.js";
import { requireAuth, requireAdmin } from "../hooks/requireAuth.js";
import { getSyncUrl } from "../lib/syncUrl.js";

const FETCH_TIMEOUT = 30 * 1000; // 30 seconds
const SYNC_OPERATION_TIMEOUT = 15 * 60 * 1000; // 15 minutes

function createFetchWithTimeout(timeout: number) {
  return (url: string, init?: RequestInit) => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => { controller.abort(); }, timeout);
    return fetch(url, { ...init, signal: controller.signal }).finally(() => { clearTimeout(timeoutId); });
  };
}

export function syncRoutes(app: FastifyInstance): void {
  const fetchWithTimeout = createFetchWithTimeout(FETCH_TIMEOUT);
  const fetchSyncOperationWithTimeout = createFetchWithTimeout(SYNC_OPERATION_TIMEOUT);

  app.get("/api/sync/status", { preHandler: requireAuth }, async (_req, reply) => {
    const base = await getSyncUrl();
    try {
      const res = await fetchWithTimeout(`${base}/sync/status`);
      return await reply.send(await res.json());
    } catch {
      return await reply.send({ inProgress: false, phase: "unavailable", progress: 0, elapsedSeconds: 0 });
    }
  });

  app.get("/api/sync/inputs", { preHandler: requireAuth }, async (_req, reply) => {
    const base = await getSyncUrl();
    try {
      const res = await fetchWithTimeout(`${base}/sync/inputs`);
      return await reply.send(await res.json());
    } catch {
      return await reply.send({ files: [], lastSyncAt: null });
    }
  });

  app.post<{ Body: Record<string, unknown> }>("/api/sync", { preHandler: requireAuth }, async (req, reply) => {
    const base = await getSyncUrl();
    try {
      let body = req.body;
      if (!body["config"]) {
        const configSetting = await Setting.findOne({ where: { name: "configpath" } });
        if (configSetting?.value) {
          body = { ...body, config: configSetting.value };
        }
      }
      body = { ...body, preview: true };
      const res = await fetchSyncOperationWithTimeout(`${base}/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      return await reply.code(res.status).send(await res.json());
    } catch {
      return await reply.code(503).send({ error: "Sync service is unavailable" });
    }
  });

  app.get("/api/sync/health", { preHandler: requireAuth }, async (_req, reply) => {
    const base = await getSyncUrl();
    try {
      const res = await fetchWithTimeout(`${base}/health`);
      return await reply.send({ available: res.ok });
    } catch {
      return await reply.send({ available: false });
    }
  });

  app.get("/api/sync/url", { preHandler: requireAuth }, async (_req, reply) => {
    return await reply.send({ url: await getSyncUrl() });
  });

  app.put<{ Body: { url: string } }>("/api/sync/url", { preHandler: requireAdmin }, async (req, reply) => {
    const url = (req.body as { url?: unknown }).url;
    if (typeof url !== "string" || !url.trim()) {
      return await reply.code(400).send({ error: "url must be a non-empty string" });
    }
    const [setting] = await Setting.findOrCreate({
      where: { name: "syncurl" },
      defaults: { name: "syncurl", type: "string", value: url.trim() },
    });
    setting.value = url.trim();
    await setting.save();
    return await reply.send({ url: setting.value });
  });

  app.post("/api/sync/confirm", { preHandler: requireAuth }, async (_req, reply) => {
    const base = await getSyncUrl();
    try {
      const res = await fetchSyncOperationWithTimeout(`${base}/sync/confirm`, { method: "POST" });
      return await reply.code(res.status).send(await res.json());
    } catch {
      return await reply.code(503).send({ error: "Sync service is unavailable" });
    }
  });

  app.post("/api/sync/cancel", { preHandler: requireAuth }, async (_req, reply) => {
    const base = await getSyncUrl();
    try {
      const res = await fetchWithTimeout(`${base}/sync/cancel`, { method: "POST" });
      return await reply.code(res.status).send(await res.json());
    } catch {
      return await reply.code(503).send({ error: "Sync service is unavailable" });
    }
  });

  app.post("/api/sync/config/reload", { preHandler: requireAuth }, async (_req, reply) => {
    const base = await getSyncUrl();
    try {
      const res = await fetchWithTimeout(`${base}/config/reload`, { method: "POST" });
      return await reply.code(res.status).send(await res.json());
    } catch {
      return await reply.code(503).send({ error: "Sync service is unavailable" });
    }
  });
}
