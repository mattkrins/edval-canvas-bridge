import Fastify from "fastify";
import staticFiles from "@fastify/static";
import sensible from "@fastify/sensible";
import cookie from "@fastify/cookie";
import jwt from "@fastify/jwt";
import { join } from "path";
import { fileURLToPath } from "url";
import { connectDB } from "./db/connection.js";
import { setupRoutes } from "./routes/setup.js";
import { authRoutes } from "./routes/auth.js";
import { userRoutes } from "./routes/users.js";
import { configRoutes } from "./routes/config.js";
import { settingsRoutes } from "./routes/settings.js";
import { syncRoutes } from "./routes/sync.js";
import { logRoutes } from "./routes/logs.js";
import { backupRoutes } from "./routes/backups.js";
import { versionRoutes } from "./routes/version.js";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

const JWT_SECRET = process.env["JWT_SECRET"] ?? "dev-secret-change-in-production";

if (JWT_SECRET === "dev-secret-change-in-production") {
  console.warn("\n⚠️  WARNING: Using default JWT secret 'dev-secret-change-in-production'");
  console.warn("   This is insecure and MUST NOT be used in production.");
  console.warn("   Set the JWT_SECRET environment variable to a strong random value.\n");
}

const app = Fastify({ logger: true });

// Connect to DB before accepting requests
await connectDB();

// Register plugins directly on the root instance so their decorators
// (app.jwt, reply.unauthorized, etc.) are available to all route plugins.
await app.register(sensible);
await app.register(cookie);
await app.register(jwt, {
  secret: JWT_SECRET,
  cookie: { cookieName: "token", signed: false },
  sign: { expiresIn: "8h" },
});

// API routes
app.register(setupRoutes);
app.register(authRoutes);
app.register(userRoutes);
app.register(configRoutes);
app.register(settingsRoutes);
app.register(syncRoutes);
app.register(logRoutes);
app.register(backupRoutes);
app.register(versionRoutes);

// Serve compiled React app in production
app.register(staticFiles, {
  root: join(__dirname, "../../dist/client"),
  prefix: "/",
});

// Fallback to index.html for SPA routing
app.setNotFoundHandler((_req, reply) => {
  return reply.sendFile("index.html");
});

const PORT = Number(process.env["PORT"] ?? 3822);

await app.listen({ port: PORT, host: "0.0.0.0" });
