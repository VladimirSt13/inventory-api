import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Db } from "../src/db/client.js";
import {
  changeRole,
  createEmployee,
  deactivateEmployee,
  listEmployees,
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
