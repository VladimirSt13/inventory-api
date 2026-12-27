import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Db } from "../src/db/client.js";
import {
  changeRole,
  createEmployee,
  deactivateEmployee,
  listEmployees,
  resetPassword,
} from "../src/employees/employee.js";
import { createTestApp, createTestDb } from "./helpers.js";

const password = "correct horse";

// The access token of Bob says "administrator" until it expires, up to 15 minutes later.
describe.each([
  ["deactivated", (db: Db, _id: number) => deactivateEmployee(db, "bob")],
  ["demoted", (db: Db, id: number) => changeRole(db, id, "storekeeper")],
])("an Administrator who was %s and has an old access token", (_case, removeAccess) => {
  let db: Db;
  let app: ReturnType<typeof createTestApp>;
  let aliceId: number;
  let bobId: number;
  let bob: string;

  beforeEach(async () => {
    db = createTestDb();
    app = createTestApp(db);
    aliceId = (await createEmployee(db, { username: "alice", password, role: "administrator" })).id;
    bobId = (await createEmployee(db, { username: "bob", password, role: "administrator" })).id;
    const login = await request(app).post("/auth/login").send({ username: "bob", password });
    bob = `Bearer ${login.body.accessToken}`;
    const before = await request(app).get("/employees").set("Authorization", bob);
    expect(before.status).toBe(200);
    removeAccess(db, bobId);
  });

  afterEach(() => {
    db.$client.close();
  });

  it("gets 403 on every route for Administrators and changes nothing", async () => {
    const before = listEmployees(db);
    const requests = [
      request(app).get("/employees"),
      request(app).post("/employees").send({ username: "mallory", password, role: "administrator" }),
      request(app).patch(`/employees/${aliceId}`).send({ role: "storekeeper" }),
      request(app).post(`/employees/${bobId}/activate`),
      request(app).post(`/employees/${aliceId}/deactivate`),
      request(app).post(`/employees/${aliceId}/reset-password`).send({ password: "temporary one" }),
    ];

    for (const req of requests) {
      const res = await req.set("Authorization", bob);
      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: "Forbidden" });
    }
    expect(listEmployees(db)).toEqual(before);
    const alice = await request(app).post("/auth/login").send({ username: "alice", password });
    expect(alice.status).toBe(200);
  });

  it("still gets 404 for an unknown route and can use the routes open to both Roles", async () => {
    expect((await request(app).get("/nope").set("Authorization", bob)).status).toBe(404);
    expect((await request(app).get("/auth/me").set("Authorization", bob)).status).toBe(200);
  });
});

describe("an Administrator whose session has ended and who has an old access token", () => {
  let db: Db;
  let app: ReturnType<typeof createTestApp>;
  let bobId: number;
  let bob: string;

  beforeEach(async () => {
    db = createTestDb();
    app = createTestApp(db);
    await createEmployee(db, { username: "alice", password, role: "administrator" });
    bobId = (await createEmployee(db, { username: "bob", password, role: "administrator" })).id;
    bob = await logIn();
    expect((await getEmployees(bob)).status).toBe(200);
  });

  afterEach(() => {
    db.$client.close();
  });

  async function logIn(): Promise<string> {
    const res = await request(app).post("/auth/login").send({ username: "bob", password });
    expect(res.status).toBe(200);
    return `Bearer ${res.body.accessToken}`;
  }

  function getEmployees(authorization: string) {
    return request(app).get("/employees").set("Authorization", authorization);
  }

  async function expectRefused(authorization: string) {
    const list = await getEmployees(authorization);
    expect(list.status).toBe(401);
    expect(list.body).toEqual({ error: "Unauthorized" });

    const add = await request(app)
      .post("/employees")
      .set("Authorization", authorization)
      .send({ username: "mallory", password, role: "administrator" });
    expect(add.status).toBe(401);
    expect(listEmployees(db).map((e) => e.username)).toEqual(["alice", "bob"]);
  }

  it("gets 401 on routes for Administrators after a password reset", async () => {
    await resetPassword(db, bobId, "temporary one");

    await expectRefused(bob);
  });

  it("gets 401 on routes for Administrators after logout, but not in another session", async () => {
    const other = await logIn();
    await request(app).post("/auth/logout").set("Authorization", bob);

    await expectRefused(bob);
    expect((await getEmployees(other)).status).toBe(200);
  });

  it("gets 401 on routes for Administrators after a change of password in another session", async () => {
    const change = await request(app)
      .post("/auth/change-password")
      .set("Authorization", await logIn())
      .send({ currentPassword: password, newPassword: "battery staple" });
    expect(change.status).toBe(200);

    await expectRefused(bob);
    expect((await getEmployees(`Bearer ${change.body.accessToken}`)).status).toBe(200);
  });

  it("still gets 404 for an unknown route and can use the routes open to both Roles", async () => {
    await resetPassword(db, bobId, "temporary one");

    expect((await request(app).get("/nope").set("Authorization", bob)).status).toBe(404);
    expect((await request(app).get("/auth/me").set("Authorization", bob)).status).toBe(200);
  });
});
