import type { FastifyInstance } from "fastify";
import { User } from "../db/models/User.js";

export function setupRoutes(app: FastifyInstance): void {
  app.get("/api/setup/status", async (_req, reply) => {
    const count = await User.count();
    return reply.send({ usersExist: count > 0 });
  });
}
