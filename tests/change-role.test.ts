import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Db } from "../src/db/client.js";
import { createEmployee, deactivateEmployee, type Role } from "../src/employees/employee.js";
import { createTestApp, createTestDb } from "./helpers.js";

const password = "correct horse";

describe("PATCH /employees/:id", () => {
  let db: Db;
  let app: ReturnType<typeof createTestApp>;
  let aliceId: number;
  let bobId: number;
  let carolId: number;

  beforeEach(async () => {
    db = createTestDb();
    app = createTestApp(db);
    const create = async (username: string, role: Role) =>
      (await createEmployee(db, { username, password, role })).id;
    aliceId = await create("alice", "administrator");
    bobId = await create("bob", "administrator");
    carolId = await create("carol", "storekeeper");
  });

  afterEach(() => {
    db.$client.close();
  });

  async function logIn(username: string) {
    const res = await request(app).post("/auth/login").send({ username, password });
    expect(res.status).toBe(200);
    return {
      authorization: `Bearer ${res.body.accessToken}`,
      refreshToken: res.body.refreshToken as string,
    };
  }

  async function refresh(refreshToken: string) {
    const res = await request(app).post("/auth/login").send({ refreshToken });
    expect(res.status).toBe(200);
    return `Bearer ${res.body.accessToken}`;
  }

  function patch(id: number | string, authorization: string, body: unknown = { role: "storekeeper" }) {
    return request(app)
      .patch(`/employees/${id}`)
      .set("Authorization", authorization)
      .send(body as object);
  }

  function getEmployees(authorization: string) {
    return request(app).get("/employees").set("Authorization", authorization);
  }

  it("promotes a Storekeeper, who gets the new Role at the next login with a refresh token", async () => {
    const alice = await logIn("alice");
    const carol = await logIn("carol");

    const res = await patch(carolId, alice.authorization, { role: "administrator" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      id: carolId,
      username: "carol",
      role: "administrator",
      active: true,
    });
    expect((await getEmployees(carol.authorization)).status).toBe(403);
    expect((await getEmployees(await refresh(carol.refreshToken))).status).toBe(200);
  });

  it("demotes another Administrator, who gets the new Role at the next login with a refresh token", async () => {
    const alice = await logIn("alice");
    const bob = await logIn("bob");

    const res = await patch(bobId, alice.authorization);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: bobId, username: "bob", role: "storekeeper", active: true });
    expect((await getEmployees(bob.authorization)).status).toBe(200);
    expect((await getEmployees(await refresh(bob.refreshToken))).status).toBe(403);
  });

  it("accepts the Role that the Employee already has", async () => {
    const res = await patch(carolId, (await logIn("alice")).authorization);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: carolId, role: "storekeeper" });
  });

  it("changes the Role of a Deactivated Employee, who stays deactivated", async () => {
    deactivateEmployee(db, "bob");

    const res = await patch(bobId, (await logIn("alice")).authorization);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: bobId, username: "bob", role: "storekeeper", active: false });
  });

  it.each(["storekeeper", "administrator"])("refuses the own id with the Role %s", async (role) => {
    const { authorization } = await logIn("alice");

    const res = await patch(aliceId, authorization, { role });

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "Cannot change own role" });
    const list = (await getEmployees(authorization)).body;
    expect(list).toContainEqual({
      id: aliceId,
      username: "alice",
      role: "administrator",
      active: true,
    });
  });

  it("keeps the last active Administrator when two Administrators demote each other", async () => {
    const alice = await logIn("alice");
    const bob = await logIn("bob");
    expect((await patch(bobId, alice.authorization)).status).toBe(200);

    // Bob's access token still carries the Role Administrator.
    const res = await patch(aliceId, bob.authorization);

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "Cannot remove last Administrator" });
    expect((await getEmployees(await refresh(alice.refreshToken))).status).toBe(200);
  });

  it("does not count a Deactivated Employee as another Administrator", async () => {
    const bob = await logIn("bob");
    deactivateEmployee(db, "bob");

    const res = await patch(aliceId, bob.authorization);

    expect(res.status).toBe(409);
    expect(res.body).toEqual({ error: "Cannot remove last Administrator" });
  });

  it.each(["999", "0", "-1", "1.5", "abc", "1e0", "99999999999999999999"])(
    "returns 404 for the unknown id %s",
    async (id) => {
      const res = await patch(id, (await logIn("alice")).authorization);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: "Not Found" });
    },
  );

  it.each([
    ["an unknown Role", { role: "admin" }],
    ["a Role in the wrong letter case", { role: "Administrator" }],
    ["a Role that is not a string", { role: ["administrator"] }],
    ["an empty object", {}],
    ["an extra field", { role: "administrator", active: false }],
    ["an array", ["administrator"]],
  ])("returns 400 for %s", async (_case, body) => {
    const res = await patch(carolId, (await logIn("alice")).authorization, body);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Bad Request" });
  });

  it("returns 400 without a body", async () => {
    const res = await request(app)
      .patch(`/employees/${carolId}`)
      .set("Authorization", (await logIn("alice")).authorization);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Bad Request" });
  });

  it("returns 403 to a Storekeeper", async () => {
    const res = await patch(carolId, (await logIn("carol")).authorization, {
      role: "administrator",
    });

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ error: "Forbidden" });
  });

  it("returns 401 without a token", async () => {
    const res = await request(app).patch(`/employees/${carolId}`).send({ role: "administrator" });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Unauthorized" });
  });
});
