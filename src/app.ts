import express, { type ErrorRequestHandler } from "express";
import type { Db } from "./db/client.js";
import { healthRouter } from "./routes/health.js";

export function createApp(db: Db) {
  const app = express();

  app.use(healthRouter(db));

  app.use((_req, res) => {
    res.status(404).json({ error: "Not Found" });
  });

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    console.error(err);
    res.status(500).json({ error: "Internal Server Error" });
  };
  app.use(errorHandler);

  return app;
}
