import express, { type ErrorRequestHandler, Router } from "express";
import { authorizeRoutes } from "./auth/authorization.js";
import { authenticate } from "./auth/middleware.js";
import { createPasswordAttemptLimiter } from "./auth/password-attempt-limiter.js";
import type { Db } from "./db/client.js";
import { isActiveAdministrator } from "./employees/employee.js";
import { authRouter, loginRouter } from "./routes/auth.js";
import { employeesRouter } from "./routes/employees.js";
import { healthRouter } from "./routes/health.js";
import { createSessions } from "./sessions/session.js";

export type AppConfig = {
  /** Secret for signing access tokens; at least 32 characters (checked by the server). */
  jwtSecret: string;
};

function canDecode(path: string): boolean {
  try {
    decodeURIComponent(path);
    return true;
  } catch {
    return false;
  }
}

export function createApp(db: Db, config: AppConfig) {
  const app = express();
  const sessions = createSessions(db, config.jwtSecret);
  // Separate, so that a stolen access token cannot be used to block login.
  const loginLimiter = createPasswordAttemptLimiter();
  const changePasswordLimiter = createPasswordAttemptLimiter();

  // Public routes. All other routes belong in `protectedRoutes`.
  app.use(healthRouter(db));
  app.use(loginRouter(db, sessions, loginLimiter));

  // Needs an access token, and the Role Administrator unless a route is marked otherwise.
  // A route that reads a body parses it itself with `express.json()`, after its markers, so
  // that a bad body does not hide a 403 or 404 answer.
  // Ends with the 404 answer, so a route mounted after it by mistake is never reached.
  const protectedRoutes = Router();
  protectedRoutes.use(authenticate(sessions));
  // Express answers 400 to a path that it cannot decode, before the Role check. Such a path
  // names nothing that exists, so it gets the same answer as an unknown route.
  protectedRoutes.use((req, res, next) => {
    if (canDecode(req.path)) next();
    else res.status(404).json({ error: "Not Found" });
  });
  protectedRoutes.use(authRouter(db, sessions, changePasswordLimiter));
  protectedRoutes.use(employeesRouter(db));
  protectedRoutes.use((_req, res) => {
    res.status(404).json({ error: "Not Found" });
  });
  authorizeRoutes(protectedRoutes, {
    isActiveAdministrator: (employeeId) => isActiveAdministrator(db, employeeId),
    isSessionActive: sessions.isActive,
  });
  app.use(protectedRoutes);

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    // Express gives client errors a 4xx status: a body that is not valid JSON or is too
    // large.
    if (err?.status >= 400 && err?.status < 500) {
      res.status(400).json({ error: "Bad Request" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Internal Server Error" });
  };
  app.use(errorHandler);

  return app;
}
