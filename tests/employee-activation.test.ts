import { afterEach, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import type { Db } from "../src/db/client.js";
import { createEmployee, deactivateEmployee } from "../src/employees/employee.js";
import { createTestApp, createTestDb } from "./helpers.js";

const password = "correct horse";

describe("Deactivate and activate through the API", () => {
  let db: Db;
  let app: ReturnType<typeof createTestApp>;
  let aliceId: number;
  let bobId: number;
  let alice: string;

  beforeEach(async () => {
    db = createTestDb();
    app = createTestApp(db);
    aliceId = (await createEmployee(db, { username: "alice", password, role: "administrator" })).id;
    bobId = (await createEmployee(db, { username: "bob", password, role: "storekeeper" })).id;
    alice = await authorizationOf("alice");
  });

  afterEach(() => {
    db.$client.close();
  });

  function logIn(username: string) {
    return request(app).post("/auth/login").send({ username, password });
  }

  async function authorizationOf(username: string): Promise<string> {
    const res = await logIn(username);
    expect(res.status).toBe(200);
    return `Bearer ${res.body.accessToken}`;
  }

  function post(path: string, authorization: string) {
    return request(app).post(path).set("Authorization", authorization);
  }

  async function isActive(id: number): Promise<boolean> {
    const res = await request(app).get("/employees").set("Authorization", alice);
    return res.body.find((e: { id: number }) => e.id === id).active;
  }

  describe("POST /employees/:id/deactivate", () => {
    it("deactivates the Employee and ends all their sessions", async () => {
      const phone = (await logIn("bob")).body;
      const laptop = (await logIn("bob")).body;

      const res = await post(`/employees/${bobId}/deactivate`, alice);

      expect(res.status).toBe(204);
      expect(await isActive(bobId)).toBe(false);
      const login = await logIn("bob");
      expect(login.status).toBe(401);
      expect(login.body).toEqual({ error: "Invalid credentials" });
      for (const { refreshToken } of [phone, laptop]) {
        const refresh = await request(app).post("/auth/login").send({ refreshToken });
        expect(refresh.status).toBe(401);
      }
    });

    it("can be repeated", async () => {
      await post(`/employees/${bobId}/deactivate`, alice);

      expect((await post(`/employees/${bobId}/deactivate`, alice)).status).toBe(204);
    });

    it("refuses the own id", async () => {
      await createEmployee(db, { username: "carol", password, role: "administrator" });

      const res = await post(`/employees/${aliceId}/deactivate`, alice);

      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: "Cannot deactivate self" });
      expect((await logIn("alice")).status).toBe(200);
    });

    it("tells the last active Administrator that they cannot deactivate self", async () => {
      const res = await post(`/employees/${aliceId}/deactivate`, alice);

      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: "Cannot deactivate self" });
    });

    it("refuses the last active Administrator to a caller who was deactivated", async () => {
      const { id: carolId } = await createEmployee(db, {
        username: "carol",
        password,
        role: "administrator",
      });
      const carol = await authorizationOf("carol");
      expect((await post(`/employees/${carolId}/deactivate`, alice)).status).toBe(204);

      // Carol's access token is still valid for up to 15 minutes.
      const res = await post(`/employees/${aliceId}/deactivate`, carol);

      expect(res.status).toBe(409);
      expect(res.body).toEqual({ error: "Cannot remove last Administrator" });
      expect((await logIn("alice")).status).toBe(200);
    });
  });

  describe("POST /employees/:id/activate", () => {
    it("lets a Deactivated Employee sign in with the same password", async () => {
      deactivateEmployee(db, "bob");

      const res = await post(`/employees/${bobId}/activate`, alice);

      expect(res.status).toBe(204);
      expect(await isActive(bobId)).toBe(true);
      const login = await logIn("bob");
      expect(login.status).toBe(200);
      expect(login.body.passwordChangeRequired).toBe(false);
    });

    it("does not bring back the sessions from before the deactivation", async () => {
      const { refreshToken } = (await logIn("bob")).body;
      await post(`/employees/${bobId}/deactivate`, alice);

      await post(`/employees/${bobId}/activate`, alice);

      const res = await request(app).post("/auth/login").send({ refreshToken });
      expect(res.status).toBe(401);
    });

    it("keeps an active Employee and their sessions as they are", async () => {
      const { refreshToken } = (await logIn("bob")).body;

      expect((await post(`/employees/${bobId}/activate`, alice)).status).toBe(204);

      expect((await request(app).post("/auth/login").send({ refreshToken })).status).toBe(200);
    });
  });

  describe.each(["deactivate", "activate"])("POST /employees/:id/%s", (action) => {
    it.each(["999", "0", "-1", "1.5", "abc", "99999999999999999999"])(
      "returns 404 for the id %s",
      async (id) => {
        const res = await post(`/employees/${id}/${action}`, alice);

        expect(res.status).toBe(404);
        expect(res.body).toEqual({ error: "Not Found" });
      },
    );

    it("returns 403 Forbidden to a Storekeeper", async () => {
      const res = await post(`/employees/${aliceId}/${action}`, await authorizationOf("bob"));

      expect(res.status).toBe(403);
      expect(res.body).toEqual({ error: "Forbidden" });
    });

    it("returns 401 Unauthorized without a token", async () => {
      const res = await request(app).post(`/employees/${bobId}/${action}`);

      expect(res.status).toBe(401);
    });
  });
});
