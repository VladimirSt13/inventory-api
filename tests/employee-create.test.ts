import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Db } from "../src/db/client.js";
import { createEmployee, EmployeeError } from "../src/employees/employee.js";
import { createTestApp, createTestDb } from "./helpers.js";

// createEmployee is the function the CLI command `employee:create` calls.
describe("createEmployee", () => {
  let db: Db;

  beforeEach(() => {
    db = createTestDb();
  });

  afterEach(() => {
    db.$client.close();
  });

  it("creates an Administrator with a permanent password who can sign in", async () => {
    await createEmployee(db, { username: "Bob.Smith_2-a", password: "12345678", role: "administrator" });
    const app = createTestApp(db);

    const login = await request(app)
      .post("/auth/login")
      .send({ username: "bob.smith_2-a", password: "12345678" });
    expect(login.status).toBe(200);
    expect(login.body.passwordChangeRequired).toBe(false);

    const me = await request(app)
      .get("/auth/me")
      .set("Authorization", `Bearer ${login.body.accessToken}`);
    expect(me.body).toMatchObject({ username: "bob.smith_2-a", role: "administrator" });
  });

  it.each([
    ["too short", "ab"],
    ["too long", "a".repeat(33)],
    ["with a space", "bob smith"],
    ["with a non-Latin letter", "бобик"],
    ["with an @", "bob@shop"],
  ])("refuses a username that is %s", async (_name, username) => {
    await expect(createEmployee(db, { username, password: "12345678", role: "administrator" })).rejects.toThrow(
      EmployeeError,
    );
  });

  it("accepts usernames of 3 and 32 characters", async () => {
    await createEmployee(db, { username: "abc", password: "12345678", role: "administrator" });
    await createEmployee(db, { username: "b".repeat(32), password: "12345678", role: "administrator" });
  });

  it("refuses a password shorter than 8 characters", async () => {
    await expect(createEmployee(db, { username: "bob", password: "1234567", role: "administrator" })).rejects.toThrow(
      /at least 8 characters/,
    );
  });

  it("refuses a username that is taken in another letter case", async () => {
    await createEmployee(db, { username: "bob", password: "12345678", role: "administrator" });

    await expect(createEmployee(db, { username: "BOB", password: "abcdefgh", role: "administrator" })).rejects.toThrow(
      /taken/,
    );
  });

  it("refuses a second create with the same username that runs at the same time", async () => {
    const results = await Promise.allSettled([
      createEmployee(db, { username: "bob", password: "12345678", role: "administrator" }),
      createEmployee(db, { username: "Bob", password: "abcdefgh", role: "administrator" }),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const rejected = results.find((r) => r.status === "rejected");
    expect(rejected?.reason).toBeInstanceOf(EmployeeError);
  });
});
