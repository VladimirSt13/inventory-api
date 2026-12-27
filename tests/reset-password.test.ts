import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Db } from "../src/db/client.js";
import { createEmployee, deactivateEmployee } from "../src/employees/employee.js";
import { createTestApp, createTestDb } from "./helpers.js";

const PASSWORD = "correct horse";
const TEMPORARY_PASSWORD = "temporary one";

describe("POST /employees/:id/reset-password", () => {
  let db: Db;
  let app: ReturnType<typeof createTestApp>;
  let aliceId: number;
  let bobId: number;

  beforeEach(async () => {
    db = createTestDb();
    app = createTestApp(db);
    aliceId = (
      await createEmployee(db, { username: "alice", password: PASSWORD, role: "administrator" })
    ).id;
    bobId = (
      await createEmployee(db, { username: "bob", password: PASSWORD, role: "storekeeper" })
    ).id;
  });

  afterEach(() => {
    db.$client.close();
  });

  function logIn(username: string, password = PASSWORD) {
    return request(app).post("/auth/login").send({ username, password });
  }

  function refresh(refreshToken: string) {
    return request(app).post("/auth/login").send({ refreshToken });
  }

  async function authorizationOf(username: string): Promise<string> {
    const res = await logIn(username);
    expect(res.status).toBe(200);
    return `Bearer ${res.body.accessToken}`;
  }

  function reset(authorization: string, id: number | string, body: object) {
    return request(app)
      .post(`/employees/${id}/reset-password`)
      .set("Authorization", authorization)
      .send(body);
  }

  it("replaces the password with a temporary one", async () => {
    const res = await reset(await authorizationOf("alice"), bobId, {
      password: TEMPORARY_PASSWORD,
    });

    expect(res.status).toBe(204);
    expect(res.text).toBe("");
    expect((await logIn("bob")).status).toBe(401);
    const login = await logIn("bob", TEMPORARY_PASSWORD);
    expect(login.status).toBe(200);
    expect(login.body.passwordChangeRequired).toBe(true);
  });

  it("ends all sessions of the Employee and of nobody else", async () => {
    const administrator = (await logIn("alice")).body;
    const phone = (await logIn("bob")).body;
    const laptop = (await logIn("bob")).body;

    const res = await reset(`Bearer ${administrator.accessToken}`, bobId, {
      password: TEMPORARY_PASSWORD,
    });

    expect(res.status).toBe(204);
    for (const { refreshToken } of [phone, laptop]) {
      const refreshed = await refresh(refreshToken);
      expect(refreshed.status).toBe(401);
      expect(refreshed.body).toEqual({ error: "Invalid refresh token" });
    }
    expect((await refresh(administrator.refreshToken)).status).toBe(200);
  });

  it.each([
    ["a password of 7 characters", { password: "1234567" }],
    ["no password", {}],
    ["a password that is not a string", { password: 12345678 }],
    ["an unknown field", { password: TEMPORARY_PASSWORD, role: "administrator" }],
    ["an array", [TEMPORARY_PASSWORD]],
  ])("refuses %s and changes nothing", async (_case, body) => {
    const { refreshToken } = (await logIn("bob")).body;

    const res = await reset(await authorizationOf("alice"), bobId, body);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Bad Request" });
    expect((await logIn("bob")).status).toBe(200);
    expect((await refresh(refreshToken)).status).toBe(200);
  });

  it("refuses a request without a body", async () => {
    const res = await request(app)
      .post(`/employees/${bobId}/reset-password`)
      .set("Authorization", await authorizationOf("alice"));

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Bad Request" });
  });

  it.each(["999", "0", "abc"])("returns 404 for the unknown id %s", async (id) => {
    const res = await reset(await authorizationOf("alice"), id, { password: TEMPORARY_PASSWORD });

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Not Found" });
  });

  it("returns 403 to a Storekeeper and changes nothing", async () => {
    const res = await reset(await authorizationOf("bob"), aliceId, {
      password: TEMPORARY_PASSWORD,
    });

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "Forbidden" });
    expect((await logIn("alice")).status).toBe(200);
  });

  it("does not activate a Deactivated Employee", async () => {
    const authorization = await authorizationOf("alice");
    deactivateEmployee(db, "bob");

    const res = await reset(authorization, bobId, { password: TEMPORARY_PASSWORD });

    expect(res.status).toBe(204);
    expect((await logIn("bob", TEMPORARY_PASSWORD)).status).toBe(401);
  });

  it("lets an Administrator reset their own password, which ends their sessions", async () => {
    const { accessToken, refreshToken } = (await logIn("alice")).body;

    const res = await reset(`Bearer ${accessToken}`, aliceId, { password: TEMPORARY_PASSWORD });

    expect(res.status).toBe(204);
    expect((await refresh(refreshToken)).status).toBe(401);
    const login = await logIn("alice", TEMPORARY_PASSWORD);
    expect(login.status).toBe(200);
    expect(login.body.passwordChangeRequired).toBe(true);
  });

  it("lets an Employee who is blocked after failed attempts log in and change the password", async () => {
    const authorization = await authorizationOf("alice");
    const change = (accessToken: string, currentPassword: string) =>
      request(app)
        .post("/auth/change-password")
        .set("Authorization", `Bearer ${accessToken}`)
        .send({ currentPassword, newPassword: "battery staple" });
    const { accessToken } = (await logIn("bob")).body;
    for (let i = 0; i < 5; i++) {
      await change(accessToken, "wrong password");
      await logIn("bob", "wrong password");
    }
    expect((await change(accessToken, PASSWORD)).status).toBe(429);
    expect((await logIn("bob")).status).toBe(429);

    await reset(authorization, bobId, { password: TEMPORARY_PASSWORD });

    const login = await logIn("bob", TEMPORARY_PASSWORD);
    expect(login.status).toBe(200);
    expect((await change(login.body.accessToken, TEMPORARY_PASSWORD)).status).toBe(200);
  });

  it("keeps the block if the reset is refused", async () => {
    const authorization = await authorizationOf("alice");
    for (let i = 0; i < 5; i++) await logIn("bob", "wrong password");

    expect((await reset(authorization, bobId, { password: "short" })).status).toBe(400);

    expect((await logIn("bob")).status).toBe(429);
  });
});
