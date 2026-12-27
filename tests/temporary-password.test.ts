import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type { Db } from "../src/db/client.js";
import {
  createEmployee,
  deactivateEmployee,
  EmployeeError,
  findEmployeeByUsername,
  resetPassword,
  type Role,
} from "../src/employees/employee.js";
import { createTestApp, createTestDb } from "./helpers.js";

const FORGOTTEN_PASSWORD = "correct horse";
const TEMPORARY_PASSWORD = "temporary one";
const NEW_PASSWORD = "battery staple";

describe("temporary password", () => {
  let db: Db;
  let app: ReturnType<typeof createTestApp>;

  beforeEach(() => {
    db = createTestDb();
    app = createTestApp(db);
  });

  afterEach(() => {
    db.$client.close();
  });

  function create(username: string, role: Role = "administrator") {
    return createEmployee(db, { username, password: FORGOTTEN_PASSWORD, role });
  }

  function logIn(username: string, password: string) {
    return request(app).post("/auth/login").send({ username, password });
  }

  function refresh(refreshToken: string) {
    return request(app).post("/auth/login").send({ refreshToken });
  }

  /** Resets the password and logs in with the temporary one. */
  async function logInAfterReset(role: Role = "administrator") {
    const { id } = await create("alice", role);
    await resetPassword(db, id, TEMPORARY_PASSWORD);
    const res = await logIn("alice", TEMPORARY_PASSWORD);
    expect(res.status).toBe(200);
    return res.body as { accessToken: string; refreshToken: string };
  }

  function changePassword(accessToken: string, currentPassword: string, newPassword: string) {
    return request(app)
      .post("/auth/change-password")
      .set("Authorization", `Bearer ${accessToken}`)
      .send({ currentPassword, newPassword });
  }

  // The CLI command `employee:reset-password` calls findEmployeeByUsername and resetPassword.
  describe("resetPassword", () => {
    it("replaces the password with a temporary one", async () => {
      await create("alice");
      const employee = findEmployeeByUsername(db, "Alice")!;

      await resetPassword(db, employee.id, TEMPORARY_PASSWORD);

      expect((await logIn("alice", FORGOTTEN_PASSWORD)).status).toBe(401);
      const res = await logIn("alice", TEMPORARY_PASSWORD);
      expect(res.status).toBe(200);
      expect(res.body.passwordChangeRequired).toBe(true);
    });

    it("ends all sessions of the Employee and of nobody else", async () => {
      const { id } = await create("alice");
      await create("bob");
      const phone = (await logIn("alice", FORGOTTEN_PASSWORD)).body;
      const laptop = (await logIn("alice", FORGOTTEN_PASSWORD)).body;
      const bob = (await logIn("bob", FORGOTTEN_PASSWORD)).body;

      await resetPassword(db, id, TEMPORARY_PASSWORD);

      for (const { refreshToken } of [phone, laptop]) {
        const res = await refresh(refreshToken);
        expect(res.status).toBe(401);
        expect(res.body).toEqual({ error: "Invalid refresh token" });
      }
      expect((await refresh(bob.refreshToken)).status).toBe(200);
      expect((await logIn("bob", FORGOTTEN_PASSWORD)).body.passwordChangeRequired).toBe(false);
    });

    it("refuses a password of 7 characters and changes nothing", async () => {
      const { id } = await create("alice");
      const { refreshToken } = (await logIn("alice", FORGOTTEN_PASSWORD)).body;

      await expect(resetPassword(db, id, "1234567")).rejects.toThrow(EmployeeError);

      expect((await logIn("alice", FORGOTTEN_PASSWORD)).status).toBe(200);
      expect((await refresh(refreshToken)).status).toBe(200);
    });

    it("returns undefined for an unknown id", async () => {
      expect(await resetPassword(db, 999, TEMPORARY_PASSWORD)).toBeUndefined();
    });

    it("does not activate a Deactivated Employee", async () => {
      await create("bob");
      const { id } = await create("alice");
      deactivateEmployee(db, "alice");

      await resetPassword(db, id, TEMPORARY_PASSWORD);

      expect((await logIn("alice", TEMPORARY_PASSWORD)).status).toBe(401);
    });
  });

  it("refuses a sign-in if the password is reset just before the session starts", async () => {
    const { id } = await create("alice");
    // The password is already temporary, so the flag does not show the second reset.
    await resetPassword(db, id, TEMPORARY_PASSWORD);
    // Another process (the CLI) can commit between the last check of the credentials and
    // the transaction that creates the session. Hold the transaction of the reset until then.
    const transaction = db.transaction.bind(db);
    let commitReset = () => {};
    const spy = vi.spyOn(db, "transaction");
    spy.mockImplementationOnce((...args) => {
      commitReset = () => transaction(...args);
      return undefined as never;
    });
    await resetPassword(db, id, "temporary two");
    spy.mockImplementationOnce((...args) => {
      commitReset();
      return transaction(...args);
    });

    const res = await logIn("alice", TEMPORARY_PASSWORD);

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Invalid credentials" });
    expect((await logIn("alice", "temporary two")).status).toBe(200);
  });

  it("can be set when an Employee is created", async () => {
    await createEmployee(db, {
      username: "alice",
      password: TEMPORARY_PASSWORD,
      role: "storekeeper",
      temporaryPassword: true,
    });

    const res = await logIn("alice", TEMPORARY_PASSWORD);

    expect(res.status).toBe(200);
    expect(res.body.passwordChangeRequired).toBe(true);
  });

  describe.each(["administrator", "storekeeper"] as const)("of an Employee with Role %s", (role) => {
    it.each([
      ["get", "/employees"],
      ["patch", "/employees/1"],
      ["post", "/employees/1/deactivate"],
    ] as const)("refuses %s %s with 403 Password change required", async (method, path) => {
      const { accessToken } = await logInAfterReset(role);

      const res = await request(app)
        [method](path)
        .set("Authorization", `Bearer ${accessToken}`);

      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: "Password change required" });
    });

    it("allows GET /auth/me", async () => {
      const { accessToken } = await logInAfterReset(role);

      const res = await request(app).get("/auth/me").set("Authorization", `Bearer ${accessToken}`);

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ username: "alice", role });
    });

    it("allows POST /auth/logout", async () => {
      const { accessToken, refreshToken } = await logInAfterReset(role);

      const res = await request(app)
        .post("/auth/logout")
        .set("Authorization", `Bearer ${accessToken}`);

      expect(res.status).toBe(204);
      expect((await refresh(refreshToken)).status).toBe(401);
    });

    it("gives 404 for an unknown route", async () => {
      const { accessToken } = await logInAfterReset(role);

      const res = await request(app)
        .get("/does-not-exist")
        .set("Authorization", `Bearer ${accessToken}`);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: "Not Found" });
    });
  });

  it("stays temporary after a login with the refresh token", async () => {
    const { refreshToken } = await logInAfterReset();

    const res = await refresh(refreshToken);

    expect(res.status).toBe(200);
    expect(res.body.passwordChangeRequired).toBe(true);
    const list = await request(app)
      .get("/employees")
      .set("Authorization", `Bearer ${res.body.accessToken}`);
    expect(list.status).toBe(403);
  });

  it("opens the other routes after the password is changed", async () => {
    const { accessToken } = await logInAfterReset();

    const changed = await changePassword(accessToken, TEMPORARY_PASSWORD, NEW_PASSWORD);

    expect(changed.status).toBe(200);
    expect(changed.body.passwordChangeRequired).toBe(false);
    const list = await request(app)
      .get("/employees")
      .set("Authorization", `Bearer ${changed.body.accessToken}`);
    expect(list.status).toBe(200);
    expect((await refresh(changed.body.refreshToken)).body.passwordChangeRequired).toBe(false);
    expect((await logIn("alice", NEW_PASSWORD)).body.passwordChangeRequired).toBe(false);
  });

  it("cannot be kept as the new password", async () => {
    const { accessToken } = await logInAfterReset();

    const res = await changePassword(accessToken, TEMPORARY_PASSWORD, TEMPORARY_PASSWORD);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Bad Request" });
    expect((await logIn("alice", TEMPORARY_PASSWORD)).body.passwordChangeRequired).toBe(true);
  });

  it("gives Invalid current password if the same wrong password is sent twice", async () => {
    const { accessToken } = await logInAfterReset();

    const res = await changePassword(accessToken, "wrong password", "wrong password");

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Invalid current password" });
  });

  it("may be the same as before only if the password was permanent", async () => {
    await create("alice");
    const { accessToken } = (await logIn("alice", FORGOTTEN_PASSWORD)).body;

    const res = await changePassword(accessToken, FORGOTTEN_PASSWORD, FORGOTTEN_PASSWORD);

    expect(res.status).toBe(200);
  });
});
