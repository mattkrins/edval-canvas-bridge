import type { FastifyInstance } from "fastify";
import { readFile } from "fs/promises";
import { resolve } from "path";
import { Setting } from "../db/models/Settings.js";
import { requireAuth } from "../hooks/requireAuth.js";

const DEFAULT_CONFIG_PATH = resolve(process.env["CONFIG_PATH"] ?? "./.config");

export function settingsRoutes(app: FastifyInstance): void {
  // GET /api/settings/configpath — fetch current configpath setting
  app.get("/api/settings/configpath", { preHandler: requireAuth }, async (req, reply) => {
    const setting = await Setting.findOne({ where: { name: "configpath" } });
    return await reply.send({ configpath: setting?.value ?? DEFAULT_CONFIG_PATH });
  });

  // POST /api/settings/configpath — validate and save configpath
  app.post<{ Body: { path: string } }>(
    "/api/settings/configpath",
    { preHandler: requireAuth },
    async (req, reply) => {
      const body = req.body as { path?: unknown };

      // Basic validation
      if (!body.path || typeof body.path !== "string" || body.path.trim() === "") {
        return await reply.status(400).send({ error: "Path is required and must be a non-empty string" });
      }

      try {
        // Read and parse the file
        const raw = await readFile(body.path, "utf-8");
        const config = JSON.parse(raw) as unknown;

        if (typeof config !== "object" || config === null) {
          return await reply.status(400).send({ error: "Config file must be a JSON object" });
        }

        const configObj = config as Record<string, unknown>;

        // Check for required keys
        if (!configObj["canvas"]) {
          return await reply.status(400).send({ error: "Config file is missing 'canvas' section" });
        }
        if (!configObj["template"]) {
          return await reply.status(400).send({ error: "Config file is missing 'template' section" });
        }

        const paths = configObj["paths"];
        if (typeof paths !== "object" || paths === null) {
          return await reply.status(400).send({ error: "Config file is missing 'paths' section" });
        }

        const pathsRecord = paths as Record<string, unknown>;
        if (!pathsRecord["config"]) {
          return await reply.status(400).send({ error: "Config file is missing 'paths.config' key" });
        }

        // Save or update the setting
        const [setting] = await Setting.findOrCreate({
          where: { name: "configpath" },
          defaults: { name: "configpath", type: "string", value: body.path },
        });
        setting.value = body.path;
        await setting.save();

        return await reply.send({ configpath: body.path });
      } catch (err) {
        if (err instanceof Error) {
          if (err.message.includes("ENOENT") || err.message.includes("no such file")) {
            return await reply.status(400).send({ error: "Config file not found at specified path" });
          }
          if (err instanceof SyntaxError) {
            return await reply.status(400).send({ error: "Config file is not valid JSON" });
          }
        }
        throw err;
      }
    },
  );
}
