import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "../src/app.js";
import type { Db } from "../src/db/client.js";
import { createEmployee } from "../src/employees/employee.js";
import { createTestApp, createTestDb } from "./helpers.js";

async function logIn(app: ReturnType<typeof createTestApp>): Promise<string> {
  const res = await request(app)
    .post("/auth/login")
    .send({ username: "alice", password: "correct horse" });
  expect(res.status).toBe(200);
  return res.body.accessToken;
}

describe("GET /auth/me", () => {
  let db: Db;
  let employeeId: number;

  beforeEach(async () => {
    db = createTestDb();
    employeeId = (await createEmployee(db, { username: "Alice", password: "correct horse", role: "administrator" })).id;
  });

  afterEach(() => {
    vi.useRealTimers();
    db.$client.close();
  });

  it("returns the id, username and Role of the signed-in Employee", async () => {
    const app = createTestApp(db);
    const token = await logIn(app);

    const res = await request(app).get("/auth/me").set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: employeeId, username: "alice", role: "administrator" });
  });

  it("accepts the Bearer scheme in any letter case", async () => {
    const app = createTestApp(db);
    const token = await logIn(app);

    const res = await request(app).get("/auth/me").set("Authorization", `bearer ${token}`);

    expect(res.status).toBe(200);
  });

  it("returns 401 Unauthorized without a token", async () => {
    const res = await request(createTestApp(db)).get("/auth/me");

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Unauthorized" });
  });

  it.each([
    ["a token that is not a JWT", "Bearer not-a-jwt"],
    ["a header without the Bearer scheme", "Basic YWxpY2U6eA=="],
  ])("returns 401 Unauthorized for %s", async (_name, header) => {
    const res = await request(createTestApp(db)).get("/auth/me").set("Authorization", header);

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Unauthorized" });
  });

  it("returns 401 Unauthorized for a token signed with another secret", async () => {
    const otherApp = createApp(db, { jwtSecret: "another-secret-that-is-at-least-32-chars" });
    const token = await logIn(otherApp);

    const res = await request(createTestApp(db))
      .get("/auth/me")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Unauthorized" });
  });

  it("accepts the access token until 15 minutes after sign-in and rejects it after that", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T10:00:00.000Z"));
    const app = createTestApp(db);
    const token = await logIn(app);

    vi.setSystemTime(new Date("2026-01-01T10:14:59.000Z"));
    const stillValid = await request(app).get("/auth/me").set("Authorization", `Bearer ${token}`);
    expect(stillValid.status).toBe(200);

    vi.setSystemTime(new Date("2026-01-01T10:15:00.000Z"));
    const expired = await request(app).get("/auth/me").set("Authorization", `Bearer ${token}`);
    expect(expired.status).toBe(401);
    expect(expired.body).toEqual({ error: "Unauthorized" });
  });
});
