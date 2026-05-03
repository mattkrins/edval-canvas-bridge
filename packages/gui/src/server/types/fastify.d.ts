import type { UserGroup } from "../db/models/User.js";

export interface JwtPayload {
  id: number;
  username: string;
  group: UserGroup;
}

// Tell @fastify/jwt the shape of our token payload and request.user
declare module "@fastify/jwt" {
  interface FastifyJWT {
    payload: JwtPayload;
    user: JwtPayload;
  }
}
