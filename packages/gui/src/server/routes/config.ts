import type { FastifyInstance } from "fastify";
import { readFile, writeFile } from "fs/promises";
import { resolve } from "path";
import type { EdvalToCanvasConfig } from "@mattkrins/edval-canvas-contracts";
import { requireAdmin } from "../hooks/requireAuth.js";
import { Setting } from "../db/models/Settings.js";
import { getSyncUrl } from "../lib/syncUrl.js";

const DEFAULT_CONFIG_PATH = resolve(process.env["CONFIG_PATH"] ?? "./.config");

// Get the config path from settings or fall back to default
async function getConfigPath(): Promise<string> {
  const setting = await Setting.findOne({ where: { name: "configpath" } });
  return setting?.value ?? DEFAULT_CONFIG_PATH;
}

export function configRoutes(app: FastifyInstance): void {
  // GET /api/config — read the config file from disk
  app.get("/api/config", { preHandler: requireAdmin }, async (_req, reply) => {
    try {
      const configPath = await getConfigPath();
      const raw = await readFile(configPath, "utf-8");
      const data = JSON.parse(raw) as EdvalToCanvasConfig;
      return await reply.send(data);
    } catch (err) {
      let errorMessage = "Failed to load config file";
      const configPath = await getConfigPath();

      if (err instanceof Error) {
        const errorCode = (err as NodeJS.ErrnoException).code;
        if (errorCode === "ENOENT") {
          errorMessage = `Config file not found at: ${configPath}`;
        } else if (errorCode === "EACCES") {
          errorMessage = `Permission denied reading config file at: ${configPath}`;
        } else if (err.message.includes("JSON")) {
          errorMessage = `Config file contains invalid JSON: ${err.message}`;
        } else {
          errorMessage = err.message;
        }
      }

      return reply.code(400).send({ error: errorMessage });
    }
  });

  // PUT /api/config — write validated config back to disk
  app.put<{ Body: EdvalToCanvasConfig }>(
    "/api/config",
    { preHandler: requireAdmin },
    async (req, reply) => {
      const body = req.body;

      // Basic structural validation — ensure all top-level keys are present
      const required: (keyof EdvalToCanvasConfig)[] = [
        "canvas",
        "paths",
        "template",
        "ignore",
        "autoenroll",
        "cleanup",
      ];
      const bodyRecord = body as unknown as Record<string, unknown>;
      for (const key of required) {
        const keyString = key;
        if (bodyRecord[keyString] === undefined || bodyRecord[keyString] === null) {
          return reply
            .status(400)
            .send({ error: `Missing required config section: "${keyString}"` });
        }
      }

      const configPath = await getConfigPath();
      await writeFile(configPath, JSON.stringify(body, null, 4), "utf-8");

      // Best-effort: notify the CLI server that the config has changed on disk
      try {
        const syncUrl = await getSyncUrl();
        await fetch(`${syncUrl}/config/reload`, { method: "POST" });
      } catch { /* CLI server may not be running — this is expected */ }

      return reply.send(body);
    },
  );
}
