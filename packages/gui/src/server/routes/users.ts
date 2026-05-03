import type { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import { User, type UserGroup } from "../db/models/User.js";
import { requireAdmin } from "../hooks/requireAuth.js";

interface CreateBody {
  username: string;
  password: string;
  group: UserGroup;
}

interface UpdateBody {
  username?: string;
  password?: string;
  group?: UserGroup;
}

interface IdParams {
  id: string;
}

export function userRoutes(app: FastifyInstance): void {
  // All routes in this module require admin
  app.addHook("preHandler", requireAdmin);

  // GET /api/users
  app.get("/api/users", async (_req, reply) => {
    const users = await User.findAll();
    return reply.send(users.map((u) => u.toSafeObject()));
  });

  // POST /api/users
  app.post<{ Body: CreateBody }>("/api/users", async (req, reply) => {
    const { username, password, group } = req.body;
    if (!username.trim() || !password || password.length < 8) {
      return reply.status(400).send({ error: "Invalid username or password (min 8 chars)" });
    }

    const hashed = await bcrypt.hash(password, 12);
    const user = await User.create({ username: username.trim(), password: hashed, group });
    return reply.status(201).send(user.toSafeObject());
  });

  // GET /api/users/:id
  app.get<{ Params: IdParams }>("/api/users/:id", async (req, reply) => {
    const user = await User.findByPk(Number(req.params.id));
    if (!user) return reply.status(404).send({ error: "User not found" });
    return reply.send(user.toSafeObject());
  });

  // PUT /api/users/:id
  app.put<{ Params: IdParams; Body: UpdateBody }>("/api/users/:id", async (req, reply) => {
    const user = await User.findByPk(Number(req.params.id));
    if (!user) return reply.status(404).send({ error: "User not found" });

    const updates: Partial<{ username: string; password: string; group: UserGroup }> = {};
    if (req.body.username !== undefined) updates.username = req.body.username.trim();
    if (req.body.group !== undefined) {
      if (Number(req.params.id) === req.user.id) {
        return reply.status(403).send({ error: "You cannot change your own role" });
      }
      updates.group = req.body.group;
    }
    if (req.body.password !== undefined) {
      if (req.body.password.length < 8) {
        return reply.status(400).send({ error: "Password must be at least 8 characters" });
      }
      updates.password = await bcrypt.hash(req.body.password, 12);
    }

    await user.update(updates);
    return reply.send(user.toSafeObject());
  });

  // DELETE /api/users/:id
  app.delete<{ Params: IdParams }>("/api/users/:id", async (req, reply) => {
    const targetId = Number(req.params.id);

    const user = await User.findByPk(targetId);
    if (!user) return reply.status(404).send({ error: "User not found" });

    // Prevent deletion of the last admin account
    if (user.group === "admin") {
      const adminCount = await User.count({ where: { group: "admin" } });
      if (adminCount <= 1) {
        return reply.status(403).send({ error: "Cannot delete the last admin account" });
      }
    }

    await user.destroy();
    return reply.status(204).send();
  });
}
