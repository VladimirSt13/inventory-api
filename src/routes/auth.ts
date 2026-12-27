import express, { Router } from "express";
import { openToStorekeepers, openWithTemporaryPassword } from "../auth/authorization.js";
import type { LoginRateLimiter } from "../auth/login-rate-limiter.js";
import type { Db } from "../db/client.js";
import { EmployeeError, findEmployeeById, verifyCredentials } from "../employees/employee.js";
import type { Sessions } from "../sessions/session.js";

type LoginBody =
  | { kind: "password"; username: string; password: string }
  | { kind: "refreshToken"; refreshToken: string };

function hasExactKeys(body: object, keys: string[]): boolean {
  const actual = Object.keys(body);
  return actual.length === keys.length && keys.every((k) => actual.includes(k));
}

/** The body must have exactly one of the two shapes, with string fields. */
function parseLoginBody(body: unknown): LoginBody | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (
    hasExactKeys(b, ["username", "password"]) &&
    typeof b.username === "string" &&
    typeof b.password === "string"
  ) {
    return { kind: "password", username: b.username, password: b.password };
  }
  if (hasExactKeys(b, ["refreshToken"]) && typeof b.refreshToken === "string") {
    return { kind: "refreshToken", refreshToken: b.refreshToken };
  }
  return null;
}

function parseChangePasswordBody(body: unknown) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const { currentPassword, newPassword } = body as Record<string, unknown>;
  if (
    !hasExactKeys(body, ["currentPassword", "newPassword"]) ||
    typeof currentPassword !== "string" ||
    typeof newPassword !== "string"
  ) {
    return null;
  }
  return { currentPassword, newPassword };
}

/** POST /auth/login: public. */
export function loginRouter(db: Db, sessions: Sessions, rateLimiter: LoginRateLimiter) {
  const router = Router();

  router.post("/auth/login", express.json(), async (req, res) => {
    const body = parseLoginBody(req.body);
    if (!body) {
      res.status(400).json({ error: "Bad Request" });
      return;
    }
    if (body.kind === "refreshToken") {
      // Not rate-limited: the limit applies only to login with a password.
      const pair = await sessions.refresh(body.refreshToken);
      if (!pair) {
        res.status(401).json({ error: "Invalid refresh token" });
        return;
      }
      res.status(200).json(pair);
      return;
    }
    if (rateLimiter.isBlocked(body.username)) {
      res.status(429).json({ error: "Too Many Requests" });
      return;
    }
    const verified = await verifyCredentials(db, body.username, body.password);
    // Check again: parallel attempts may have reached the limit during the hashing.
    // The result must stay hidden then, or parallel guesses would get past the limit.
    if (rateLimiter.isBlocked(body.username)) {
      res.status(429).json({ error: "Too Many Requests" });
      return;
    }
    const pair = verified && (await sessions.start(verified));
    if (!pair) {
      rateLimiter.recordFailure(body.username);
      res.status(401).json({ error: "Invalid credentials" });
      return;
    }
    rateLimiter.clear(body.username);
    res.status(200).json(pair);
  });

  return router;
}

/** Routes for any signed-in Employee, also with a temporary password. Mount after the authentication middleware. */
export function authRouter(db: Db, sessions: Sessions) {
  const router = Router();

  router.get("/auth/me", openToStorekeepers, openWithTemporaryPassword, (req, res) => {
    const employee = findEmployeeById(db, req.auth!.employeeId);
    if (!employee) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    res.status(200).json({ id: employee.id, username: employee.username, role: employee.role });
  });

  router.post("/auth/logout", openToStorekeepers, openWithTemporaryPassword, (req, res) => {
    sessions.end(req.auth!.sessionId);
    res.status(204).end();
  });

  router.post("/auth/change-password", openToStorekeepers, openWithTemporaryPassword, express.json(), async (req, res) => {
    const body = parseChangePasswordBody(req.body);
    if (!body) {
      res.status(400).json({ error: "Bad Request" });
      return;
    }
    try {
      const result = await sessions.changePassword(
        req.auth!,
        body.currentPassword,
        body.newPassword,
      );
      if (result.ok) {
        res.status(200).json(result.pair);
      } else if (result.reason === "session ended") {
        res.status(401).json({ error: "Unauthorized" });
      } else {
        // Not 401: a client treats 401 as an expired access token.
        res.status(400).json({ error: "Invalid current password" });
      }
    } catch (err) {
      if (!(err instanceof EmployeeError)) throw err;
      res.status(400).json({ error: "Bad Request" });
    }
  });

  return router;
}
