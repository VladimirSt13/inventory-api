import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import { testConfig } from "./helpers.js";
import { createDb, type Db } from "../src/db/client.js";

describe("GET /health", () => {
  let db: Db;

  beforeEach(() => {
    db = createDb(":memory:");
  });

  afterEach(() => {
    if (db.$client.open) db.$client.close();
  });

  it("returns 200 and status ok without an access token when the database is reachable", async () => {
    const res = await request(createApp(db, testConfig)).get("/health");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("returns 503 and status error when the database is unreachable", async () => {
    db.$client.close();

    const res = await request(createApp(db, testConfig)).get("/health");

    expect(res.status).toBe(503);
    expect(res.body).toEqual({ status: "error" });
  });
});
