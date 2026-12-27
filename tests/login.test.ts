import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Db } from "../src/db/client.js";
import { createEmployee } from "../src/employees/employee.js";
import { createTestApp, createTestDb } from "./helpers.js";

describe("POST /auth/login with a password", () => {
  let db: Db;

  beforeEach(async () => {
    db = createTestDb();
    await createEmployee(db, { username: "alice", password: "correct horse", role: "administrator" });
  });

  afterEach(() => {
    db.$client.close();
  });

  it("returns a token pair for an Employee created by the CLI module", async () => {
    const res = await request(createTestApp(db))
      .post("/auth/login")
      .send({ username: "alice", password: "correct horse" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      accessToken: expect.any(String),
      accessTokenExpiresAt: expect.any(String),
      refreshToken: expect.any(String),
      refreshTokenExpiresAt: expect.any(String),
      passwordChangeRequired: false,
    });
  });

  it("gives expiry times of 15 minutes for the access token and 7 days for the refresh token", async () => {
    const before = Date.now();
    const res = await request(createTestApp(db))
      .post("/auth/login")
      .send({ username: "alice", password: "correct horse" });
    const after = Date.now();

    // The tokens are issued at some time between `before` and `after`.
    const access = Date.parse(res.body.accessTokenExpiresAt);
    const refresh = Date.parse(res.body.refreshTokenExpiresAt);
    const minutes15 = 15 * 60 * 1000;
    const days7 = 7 * 24 * 60 * 60 * 1000;
    // The access token expires at a whole second, so up to 1 second earlier.
    expect(access).toBeGreaterThan(before + minutes15 - 1000);
    expect(access).toBeLessThanOrEqual(after + minutes15);
    expect(refresh).toBeGreaterThanOrEqual(before + days7);
    expect(refresh).toBeLessThanOrEqual(after + days7);
  });

  it("accepts the username in any letter case", async () => {
    const res = await request(createTestApp(db))
      .post("/auth/login")
      .send({ username: "ALICE", password: "correct horse" });

    expect(res.status).toBe(200);
  });

  it("returns 401 Invalid credentials for a wrong password", async () => {
    const res = await request(createTestApp(db))
      .post("/auth/login")
      .send({ username: "alice", password: "wrong password" });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Invalid credentials" });
  });

  it("returns 401 Invalid credentials for an unknown username", async () => {
    const res = await request(createTestApp(db))
      .post("/auth/login")
      .send({ username: "bob", password: "correct horse" });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Invalid credentials" });
  });

  it.each([
    ["both login shapes", { username: "alice", password: "correct horse", refreshToken: "x" }],
    ["neither shape", {}],
    ["only a username", { username: "alice" }],
    ["a password that is not a string", { username: "alice", password: 12345678 }],
    ["a username that is not a string", { username: ["alice"], password: "correct horse" }],
    ["a refresh token that is not a string", { refreshToken: 1 }],
    ["an unknown field", { username: "alice", password: "correct horse", extra: true }],
    ["an array", [{ username: "alice", password: "correct horse" }]],
  ])("returns 400 Bad Request for a body with %s", async (_name, body) => {
    const res = await request(createTestApp(db)).post("/auth/login").send(body);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Bad Request" });
  });

  it("returns 400 Bad Request for a body that is not valid JSON", async () => {
    const res = await request(createTestApp(db))
      .post("/auth/login")
      .set("Content-Type", "application/json")
      .send('{"username": "alice",');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Bad Request" });
  });

  it("returns 400 Bad Request for a request without a JSON body", async () => {
    const res = await request(createTestApp(db)).post("/auth/login");

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Bad Request" });
  });
});
