import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type { Db } from "../src/db/client.js";
import {
  createEmployee,
  deactivateEmployee,
  EmployeeError,
  LastAdministratorError,
  verifyCredentials,
} from "../src/employees/employee.js";
import { createTestApp, createTestDb } from "./helpers.js";

// deactivateEmployee is the function the CLI command `employee:deactivate` calls.
describe("deactivateEmployee", () => {
  let db: Db;
  let app: ReturnType<typeof createTestApp>;

  beforeEach(async () => {
    db = createTestDb();
    app = createTestApp(db);
    await createEmployee(db, { username: "alice", password: "correct horse", role: "administrator" });
    // The last active Administrator cannot be deactivated, so there is a second one.
    await createEmployee(db, { username: "carol", password: "correct horse", role: "administrator" });
  });

  afterEach(() => {
    db.$client.close();
  });

  function logIn(username: string, password = "correct horse") {
    return request(app).post("/auth/login").send({ username, password });
  }

  it("makes login with the right password fail like a wrong password", async () => {
    deactivateEmployee(db, "Alice");

    const res = await logIn("alice");

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Invalid credentials" });
  });

  it("ends all sessions of the Employee", async () => {
    const phone = (await logIn("alice")).body;
    const laptop = (await logIn("alice")).body;

    deactivateEmployee(db, "alice");

    for (const { refreshToken } of [phone, laptop]) {
      const res = await request(app).post("/auth/login").send({ refreshToken });
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: "Invalid refresh token" });
    }
  });

  it("does not affect other Employees", async () => {
    await createEmployee(db, { username: "bob", password: "correct horse", role: "administrator" });
    const { refreshToken } = (await logIn("bob")).body;

    deactivateEmployee(db, "alice");

    expect((await request(app).post("/auth/login").send({ refreshToken })).status).toBe(200);
    expect((await logIn("bob")).status).toBe(200);
  });

  it("keeps the record, so the username stays taken", async () => {
    deactivateEmployee(db, "alice");

    await expect(
      createEmployee(db, { username: "alice", password: "correct horse", role: "administrator" }),
    ).rejects.toThrow(/taken/);
  });

  it("can be repeated", () => {
    deactivateEmployee(db, "alice");

    expect(() => deactivateEmployee(db, "alice")).not.toThrow();
  });

  it("refuses an unknown username", () => {
    expect(() => deactivateEmployee(db, "nobody")).toThrow(EmployeeError);
  });

  it("refuses the last active Administrator, who can still sign in", async () => {
    // Neither a Deactivated Administrator nor a Storekeeper counts.
    await createEmployee(db, { username: "dave", password: "correct horse", role: "storekeeper" });
    deactivateEmployee(db, "carol");
    const { refreshToken } = (await logIn("alice")).body;

    expect(() => deactivateEmployee(db, "alice")).toThrow(LastAdministratorError);

    expect((await request(app).post("/auth/login").send({ refreshToken })).status).toBe(200);
    expect((await logIn("alice")).status).toBe(200);
  });

  it("deactivates a Storekeeper and repeats a deactivation when one Administrator is left", async () => {
    await createEmployee(db, { username: "dave", password: "correct horse", role: "storekeeper" });
    deactivateEmployee(db, "carol");

    deactivateEmployee(db, "carol");
    deactivateEmployee(db, "dave");

    expect((await logIn("dave")).status).toBe(401);
  });

  it("stops a sign-in whose password check is still running", async () => {
    const signIn = verifyCredentials(db, "alice", "correct horse");

    deactivateEmployee(db, "alice");

    expect(await signIn).toBeNull();
  });

  it("refuses a sign-in if the Employee is deactivated just before the session starts", async () => {
    // Another process (the CLI) can commit between the last check of the credentials and
    // the transaction that creates the session.
    const transaction = db.transaction.bind(db);
    vi.spyOn(db, "transaction").mockImplementationOnce((...args) => {
      deactivateEmployee(db, "alice");
      return transaction(...args);
    });

    const res = await logIn("alice");

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Invalid credentials" });
  });
});
