import express, { Router } from "express";
import { openToStorekeepers, openWithTemporaryPassword } from "../auth/authorization.js";
import type { PasswordAttemptLimiter } from "../auth/password-attempt-limiter.js";
import type { Db } from "../db/client.js";
import {
  EmployeeError,
  findEmployeeById,
  passwordAttemptKey,
  verifyCredentials,
} from "../employees/employee.js";
import type { Sessions } from "../sessions/session.js";
import { hasExactKeys } from "./request-body.js";

type LoginBody =
  | { kind: "password"; username: string; password: string }
  | { kind: "refreshToken"; refreshToken: string };

/** The body must have exactly one of the two shapes, with string fields. */
function parseLoginBody(body: unknown): LoginBody | null {
  if (
    hasExactKeys(body, ["username", "password"]) &&
    typeof body.username === "string" &&
    typeof body.password === "string"
  ) {
    return { kind: "password", username: body.username, password: body.password };
  }
  if (hasExactKeys(body, ["refreshToken"]) && typeof body.refreshToken === "string") {
    return { kind: "refreshToken", refreshToken: body.refreshToken };
  }
  return null;
}

function parseChangePasswordBody(body: unknown) {
  if (!hasExactKeys(body, ["currentPassword", "newPassword"])) return null;
  const { currentPassword, newPassword } = body;
  return typeof currentPassword === "string" && typeof newPassword === "string"
    ? { currentPassword, newPassword }
    : null;
}

/** POST /auth/login: public. */
export function loginRouter(db: Db, sessions: Sessions, rateLimiter: PasswordAttemptLimiter) {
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
    const attemptKey = passwordAttemptKey(db, body.username);
    if (rateLimiter.isBlocked(attemptKey)) {
      res.status(429).json({ error: "Too Many Requests" });
      return;
    }
    const verified = await verifyCredentials(db, body.username, body.password);
    // Check again: parallel attempts may have reached the limit during the hashing.
    // The result must stay hidden then, or parallel guesses would get past the limit.
    if (rateLimiter.isBlocked(attemptKey)) {
      res.status(429).json({ error: "Too Many Requests" });
      return;
    }
    const pair = verified && (await sessions.start(verified));
    if (!pair) {
      rateLimiter.recordFailure(attemptKey);
      res.status(401).json({ error: "Invalid credentials" });
      return;
    }
    rateLimiter.clear(attemptKey);
    res.status(200).json(pair);
  });

  return router;
}

/** Routes for any signed-in Employee, also with a temporary password. Mount after the authentication middleware. */
export function authRouter(db: Db, sessions: Sessions, rateLimiter: PasswordAttemptLimiter) {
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
    const username = findEmployeeById(db, req.auth!.employeeId)?.username ?? "";
    const attemptKey = passwordAttemptKey(db, username);
    if (rateLimiter.isBlocked(attemptKey)) {
      res.status(429).json({ error: "Too Many Requests" });
      return;
    }
    // Counted before the password is checked, because a right password is saved in the same
    // step: parallel guesses above the limit must not be checked at all.
    const takeBack = rateLimiter.recordFailure(attemptKey);
    try {
      const result = await sessions.changePassword(
        req.auth!,
        body.currentPassword,
        body.newPassword,
      );
      if (result.ok) {
        rateLimiter.clear(attemptKey);
        res.status(200).json(result.pair);
      } else if (result.reason === "session ended") {
        takeBack(); // The current password was right.
        res.status(401).json({ error: "Unauthorized" });
      } else {
        // Not 401: a client treats 401 as an expired access token.
        res.status(400).json({ error: "Invalid current password" });
      }
    } catch (err) {
      takeBack(); // Not a wrong current password.
      if (!(err instanceof EmployeeError)) throw err;
      res.status(400).json({ error: "Bad Request" });
    }
  });

  return router;
}
