import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Db } from "../src/db/client.js";
import { createEmployee } from "../src/employees/employee.js";
import { createTestApp, createTestDb } from "./helpers.js";

type App = ReturnType<typeof createTestApp>;

async function logInWithPassword(app: App) {
  const res = await request(app)
    .post("/auth/login")
    .send({ username: "alice", password: "correct horse" });
  expect(res.status).toBe(200);
  return res.body as { accessToken: string; refreshToken: string };
}

function logInWithRefreshToken(app: App, refreshToken: string) {
  return request(app).post("/auth/login").send({ refreshToken });
}

function logOut(app: App, accessToken: string) {
  return request(app).post("/auth/logout").set("Authorization", `Bearer ${accessToken}`);
}

describe("POST /auth/logout", () => {
  let db: Db;

  beforeEach(async () => {
    db = createTestDb();
    await createEmployee(db, { username: "alice", password: "correct horse", role: "administrator" });
  });

  afterEach(() => {
    db.$client.close();
  });

  it("returns 204 and ends the session, so its refresh token no longer works", async () => {
    const app = createTestApp(db);
    const session = await logInWithPassword(app);

    const res = await logOut(app, session.accessToken);
    expect(res.status).toBe(204);
    expect(res.text).toBe("");

    const refresh = await logInWithRefreshToken(app, session.refreshToken);
    expect(refresh.status).toBe(401);
    expect(refresh.body).toEqual({ error: "Invalid refresh token" });
  });

  it("keeps other sessions of the same Employee working", async () => {
    const app = createTestApp(db);
    const ended = await logInWithPassword(app);
    const other = await logInWithPassword(app);

    expect((await logOut(app, ended.accessToken)).status).toBe(204);

    expect((await logInWithRefreshToken(app, other.refreshToken)).status).toBe(200);
  });

  it("keeps the access token working after logout, so a repeated logout returns 204", async () => {
    const app = createTestApp(db);
    const { accessToken } = await logInWithPassword(app);
    expect((await logOut(app, accessToken)).status).toBe(204);

    const me = await request(app).get("/auth/me").set("Authorization", `Bearer ${accessToken}`);
    expect(me.status).toBe(200);
    expect((await logOut(app, accessToken)).status).toBe(204);
  });

  it("returns 401 Unauthorized without a token", async () => {
    const res = await request(createTestApp(db)).post("/auth/logout");

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Unauthorized" });
  });
});
