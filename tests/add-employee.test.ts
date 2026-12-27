import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Db } from "../src/db/client.js";
import { createEmployee, type Role } from "../src/employees/employee.js";
import { createTestApp, createTestDb } from "./helpers.js";

const PASSWORD = "correct horse";
const TEMPORARY_PASSWORD = "temporary one";
const NEW_PASSWORD = "battery staple";

describe("POST /employees", () => {
  let db: Db;
  let app: ReturnType<typeof createTestApp>;

  beforeEach(async () => {
    db = createTestDb();
    app = createTestApp(db);
    await createEmployee(db, { username: "alice", password: PASSWORD, role: "administrator" });
  });

  afterEach(() => {
    db.$client.close();
  });

  async function logIn(username: string, password: string) {
    const res = await request(app).post("/auth/login").send({ username, password });
    expect(res.status).toBe(200);
    return res.body as { accessToken: string; passwordChangeRequired: boolean };
  }

  function add(accessToken: string, body: object) {
    return request(app)
      .post("/employees")
      .set("Authorization", `Bearer ${accessToken}`)
      .send(body);
  }

  async function list(accessToken: string) {
    const res = await request(app).get("/employees").set("Authorization", `Bearer ${accessToken}`);
    expect(res.status).toBe(200);
    return res.body as { username: string }[];
  }

  it.each<Role>(["storekeeper", "administrator"])("adds an Employee with the Role %s", async (role) => {
    const { accessToken } = await logIn("alice", PASSWORD);

    const res = await add(accessToken, { username: "Bob", password: TEMPORARY_PASSWORD, role });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ id: expect.any(Number), username: "bob", role, active: true });
    expect(await list(accessToken)).toContainEqual(res.body);
  });

  it("makes the new Employee change the password after the first login", async () => {
    const { accessToken } = await logIn("alice", PASSWORD);
    await add(accessToken, { username: "bob", password: TEMPORARY_PASSWORD, role: "administrator" });

    const first = await logIn("bob", TEMPORARY_PASSWORD);
    expect(first.passwordChangeRequired).toBe(true);
    const refused = await add(first.accessToken, {
      username: "carol",
      password: TEMPORARY_PASSWORD,
      role: "storekeeper",
    });
    expect(refused.status).toBe(403);
    expect(refused.body).toEqual({ error: "Password change required" });

    const changed = await request(app)
      .post("/auth/change-password")
      .set("Authorization", `Bearer ${first.accessToken}`)
      .send({ currentPassword: TEMPORARY_PASSWORD, newPassword: NEW_PASSWORD });
    expect(changed.status).toBe(200);
    expect(await list(changed.body.accessToken)).toHaveLength(2);
    expect((await logIn("bob", NEW_PASSWORD)).passwordChangeRequired).toBe(false);
  });

  const valid = { username: "bob", password: TEMPORARY_PASSWORD, role: "storekeeper" };

  it.each<[string, object]>([
    ["an invalid username", { ...valid, username: "bob smith" }],
    ["a password shorter than 8 characters", { ...valid, password: "1234567" }],
    ["an unknown Role", { ...valid, role: "manager" }],
    ["no username", { password: valid.password, role: valid.role }],
    ["no password", { username: valid.username, role: valid.role }],
    ["no Role", { username: valid.username, password: valid.password }],
    ["a username that is not a string", { ...valid, username: 12345 }],
    ["a password that is not a string", { ...valid, password: 12345678 }],
    ["a Role that is not a string", { ...valid, role: ["storekeeper"] }],
    ["an extra field", { ...valid, active: false }],
    ["an array as the body", [valid]],
  ])("refuses %s with 400", async (_name, body) => {
    const { accessToken } = await logIn("alice", PASSWORD);

    const res = await add(accessToken, body);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Bad Request" });
    expect(await list(accessToken)).toHaveLength(1);
  });

  it("refuses a request without a body with 400", async () => {
    const { accessToken } = await logIn("alice", PASSWORD);

    const res = await request(app).post("/employees").set("Authorization", `Bearer ${accessToken}`);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Bad Request" });
  });

  it("refuses a username that is taken in another letter case with 409", async () => {
    const { accessToken } = await logIn("alice", PASSWORD);

    const res = await add(accessToken, { ...valid, username: "ALICE" });

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "Username taken" });
    expect((await logIn("alice", PASSWORD)).passwordChangeRequired).toBe(false);
  });

  it("adds only one of two Employees with the same username at the same time", async () => {
    const { accessToken } = await logIn("alice", PASSWORD);

    const results = await Promise.all([
      add(accessToken, valid),
      add(accessToken, { ...valid, username: "BOB" }),
    ]);

    expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
    expect(await list(accessToken)).toHaveLength(2);
  });

  it("refuses a Storekeeper with 403", async () => {
    await createEmployee(db, { username: "carol", password: PASSWORD, role: "storekeeper" });
    const { accessToken } = await logIn("carol", PASSWORD);

    const res = await add(accessToken, valid);

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "Forbidden" });
    expect(await list((await logIn("alice", PASSWORD)).accessToken)).toHaveLength(2);
  });

  it("refuses an anonymous caller with 401", async () => {
    const res = await request(app).post("/employees").send(valid);

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Unauthorized" });
  });
});
