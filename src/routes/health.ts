import { Router } from "express";
import { sql } from "drizzle-orm";
import type { Db } from "../db/client.js";

export function healthRouter(db: Db) {
  const router = Router();

  router.get("/health", (_req, res) => {
    try {
      db.get(sql`select 1`);
    } catch {
      res.status(503).json({ status: "error" });
      return;
    }
    res.status(200).json({ status: "ok" });
  });

  return router;
}
