import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Db } from "../src/db/client.js";
import {
  createEmployee,
  deactivateEmployee,
  EmployeeError,
  validateRole,
} from "../src/employees/employee.js";
import { createTestApp, createTestDb } from "./helpers.js";

type App = ReturnType<typeof createTestApp>;

const password = "correct horse";

async function logIn(app: App, username: string): Promise<string> {
  const res = await request(app).post("/auth/login").send({ username, password });
  expect(res.status).toBe(200);
  return `Bearer ${res.body.accessToken}`;
}

describe("Roles", () => {
  let db: Db;
  let app: App;
  let administratorId: number;
  let storekeeperId: number;

  beforeEach(async () => {
    db = createTestDb();
    app = createTestApp(db);
    administratorId = (
      await createEmployee(db, { username: "alice", password, role: "administrator" })
    ).id;
    storekeeperId = (await createEmployee(db, { username: "bob", password, role: "storekeeper" }))
      .id;
  });

  afterEach(() => {
    db.$client.close();
  });

  describe.each([
    ["Administrator", "alice", "administrator"],
    ["Storekeeper", "bob", "storekeeper"],
  ])("%s", (_name, username, role) => {
    it("sees their own Role on GET /auth/me", async () => {
      const res = await request(app)
        .get("/auth/me")
        .set("Authorization", await logIn(app, username));

      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ username, role });
    });

    it("can log out", async () => {
      const res = await request(app)
        .post("/auth/logout")
        .set("Authorization", await logIn(app, username));

      expect(res.status).toBe(204);
    });

    it.each([
      ["an unknown route", "get", "/does-not-exist"],
      ["an unknown route below a known one", "get", "/employees/1/does-not-exist"],
      ["an unknown method of a known route", "put", "/employees"],
    ] as const)("gets 404 for %s", async (_case, method, path) => {
      const res = await request(app)
        [method](path)
        .set("Authorization", await logIn(app, username));

      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: "Not Found" });
    });
  });

  describe("a body that is not valid JSON", () => {
    const send = async (username: string, method: "post" | "patch", path: string) =>
      request(app)
        [method](path)
        .set("Authorization", await logIn(app, username))
        .set("Content-Type", "application/json")
        .send("{not json");

    it.each(["alice", "bob"])("does not hide that a route is unknown (%s)", async (username) => {
      const res = await send(username, "post", "/does-not-exist");

      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: "Not Found" });
    });

    it.each([
      ["post", "/employees"],
      ["patch", "/employees/1"],
      ["post", "/employees/1/reset-password"],
    ] as const)("does not hide from a Storekeeper that %s %s is forbidden", async (method, path) => {
      const res = await send("bob", method, path);

      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: "Forbidden" });
    });

    it.each([
      ["post", "/employees"],
      ["patch", "/employees/1"],
      ["post", "/employees/1/reset-password"],
      ["post", "/auth/change-password"],
    ] as const)("returns 400 to an Administrator on %s %s", async (method, path) => {
      const res = await send("alice", method, path);

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: "Bad Request" });
    });
  });

  describe("GET /employees", () => {
    it("returns all Employees to an Administrator, Deactivated Employees included", async () => {
      const { id: carolId } = await createEmployee(db, {
        username: "carol",
        password,
        role: "storekeeper",
      });
      deactivateEmployee(db, "carol");

      const res = await request(app)
        .get("/employees")
        .set("Authorization", await logIn(app, "alice"));

      expect(res.status).toBe(200);
      expect(res.body).toEqual([
        { id: administratorId, username: "alice", role: "administrator", active: true },
        { id: storekeeperId, username: "bob", role: "storekeeper", active: true },
        { id: carolId, username: "carol", role: "storekeeper", active: false },
      ]);
    });

    it("returns 403 Forbidden to a Storekeeper", async () => {
      const authorization = await logIn(app, "bob");

      const res = await request(app).get("/employees").set("Authorization", authorization);
      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: "Forbidden" });

      const head = await request(app).head("/employees").set("Authorization", authorization);
      expect(head.status).toBe(403);
    });

    it("returns 401 Unauthorized without a token", async () => {
      const res = await request(app).get("/employees");

      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: "Unauthorized" });
    });
  });
});

// validateRole is the function the CLI command `employee:create` calls for `--role`.
describe("validateRole", () => {
  it.each(["administrator", "storekeeper"])("accepts %s", (role) => {
    expect(() => validateRole(role)).not.toThrow();
  });

  it.each(["", "admin", "Administrator", "toString"])("refuses %j", (role) => {
    expect(() => validateRole(role)).toThrow(EmployeeError);
  });
});
