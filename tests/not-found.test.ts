import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Db } from "../src/db/client.js";
import { createEmployee } from "../src/employees/employee.js";
import { createTestApp, createTestDb } from "./helpers.js";

describe("unknown route", () => {
  let db: Db;

  beforeEach(() => {
    db = createTestDb();
  });

  afterEach(() => {
    db.$client.close();
  });

  it("returns 401 for an anonymous caller, so the API does not show which routes exist", async () => {
    const res = await request(createTestApp(db)).get("/does-not-exist");

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Unauthorized" });
  });

  it("returns 404 with a JSON error body for a signed-in Employee", async () => {
    await createEmployee(db, { username: "alice", password: "correct horse", role: "administrator" });
    const app = createTestApp(db);
    const login = await request(app)
      .post("/auth/login")
      .send({ username: "alice", password: "correct horse" });

    const res = await request(app)
      .get("/does-not-exist")
      .set("Authorization", `Bearer ${login.body.accessToken}`);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Not Found" });
  });
});
