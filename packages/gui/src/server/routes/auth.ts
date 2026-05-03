import type { FastifyInstance } from "fastify";
import bcrypt from "bcryptjs";
import { User } from "../db/models/User.js";
import { requireAuth } from "../hooks/requireAuth.js";
import type { JwtPayload } from "../types/fastify.js";

interface RegisterBody {
  username: string;
  password: string;
}

interface LoginBody {
  username: string;
  password: string;
}

const COOKIE_OPTS = {
  path: "/",
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env["NODE_ENV"] === "production",
};

// Simple in-memory rate limiter for login attempts
const loginAttempts = new Map<string, { count: number; resetTime: number }>();
const MAX_ATTEMPTS = 5;
const ATTEMPT_WINDOW = 15 * 60 * 1000; // 15 minutes

function checkLoginRateLimit(ipAddress: string): boolean {
  const now = Date.now();
  const attempt = loginAttempts.get(ipAddress);

  if (!attempt || now > attempt.resetTime) {
    loginAttempts.set(ipAddress, { count: 1, resetTime: now + ATTEMPT_WINDOW });
    return true;
  }

  if (attempt.count >= MAX_ATTEMPTS) {
    return false;
  }

  attempt.count++;
  return true;
}

export function authRoutes(app: FastifyInstance): void {
  // POST /api/auth/register — create the very first admin (onboarding only)
  app.post<{ Body: RegisterBody }>("/api/auth/register", async (req, reply) => {
    const count = await User.count();
    if (count > 0) {
      return reply.status(403).send({ error: "Setup already complete" });
    }

    const { username, password } = req.body;
    if (!username.trim() || !password || password.length < 8) {
      return reply.status(400).send({ error: "Invalid username or password (min 8 chars)" });
    }

    const hashed = await bcrypt.hash(password, 12);
    const user = await User.create({ username: username.trim(), password: hashed, group: "admin" });

    const payload: JwtPayload = { id: user.id, username: user.username, group: user.group };
    const token = app.jwt.sign(payload);
    void reply.setCookie("token", token, COOKIE_OPTS);

    return reply.status(201).send({ user: user.toSafeObject() });
  });

  // POST /api/auth/login
  app.post<{ Body: LoginBody }>("/api/auth/login", async (req, reply) => {
    const ipAddress = req.ip || 'unknown';

    if (!checkLoginRateLimit(ipAddress)) {
      return reply.status(429).send({ error: "Too many login attempts. Please try again later." });
    }

    const { username, password } = req.body;
    const INVALID_MSG = "Invalid username or password";

    const user = await User.findOne({ where: { username } });
    if (!user) {
      return reply.status(401).send({ error: INVALID_MSG });
    }

    const match = await bcrypt.compare(password, user.password);
    if (!match) {
      return reply.status(401).send({ error: INVALID_MSG });
    }

    loginAttempts.delete(ipAddress);
    const payload: JwtPayload = { id: user.id, username: user.username, group: user.group };
    const token = app.jwt.sign(payload);
    void reply.setCookie("token", token, COOKIE_OPTS);

    return reply.send({ user: user.toSafeObject() });
  });

  // POST /api/auth/logout
  app.post("/api/auth/logout", (_req, reply) => {
    void reply.clearCookie("token", { path: "/" });
    return reply.send({ ok: true });
  });

  // GET /api/auth/me
  app.get("/api/auth/me", { preHandler: requireAuth }, (req, reply) => {
    return reply.send(req.user);
  });
}
