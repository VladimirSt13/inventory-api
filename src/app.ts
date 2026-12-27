import express, { type ErrorRequestHandler } from "express";
import { createLoginRateLimiter } from "./auth/login-rate-limiter.js";
import { authenticate } from "./auth/middleware.js";
import type { Db } from "./db/client.js";
import { authRouter, loginRouter } from "./routes/auth.js";
import { healthRouter } from "./routes/health.js";
import { createSessions } from "./sessions/session.js";

export type AppConfig = {
  /** Secret for signing access tokens; at least 32 characters (checked by the server). */
  jwtSecret: string;
};

export function createApp(db: Db, config: AppConfig) {
  const app = express();
  const sessions = createSessions(db, config.jwtSecret);

  // Public routes. Everything mounted after `authenticate` needs an access token.
  app.use(healthRouter(db));
  app.use(loginRouter(db, sessions, createLoginRateLimiter()));

  app.use(authenticate(sessions));
  app.use(express.json());
  app.use(authRouter(db, sessions));

  app.use((_req, res) => {
    res.status(404).json({ error: "Not Found" });
  });

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    // A body that is not valid JSON is a client error.
    if (err?.type === "entity.parse.failed") {
      res.status(400).json({ error: "Bad Request" });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "Internal Server Error" });
  };
  app.use(errorHandler);

  return app;
}
