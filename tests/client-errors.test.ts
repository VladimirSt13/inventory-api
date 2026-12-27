import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type { Db } from "../src/db/client.js";
import { createEmployee } from "../src/employees/employee.js";
import { createTestApp, createTestDb } from "./helpers.js";

type App = ReturnType<typeof createTestApp>;

const password = "correct horse";

async function logIn(app: App, username: string): Promise<string> {
  const res = await request(app).post("/auth/login").send({ username, password });
  expect(res.status).toBe(200);
  return `Bearer ${res.body.accessToken}`;
}

describe("requests that Express refuses", () => {
  let db: Db;
  let app: App;

  beforeEach(async () => {
    db = createTestDb();
    app = createTestApp(db);
    await createEmployee(db, { username: "alice", password, role: "administrator" });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    db.$client.close();
  });

  it("returns 400 for a body over the size limit and does not log it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await request(app)
      .post("/auth/login")
      .send({ username: "alice", password: "x".repeat(200_000) });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Bad Request" });
    expect(log).not.toHaveBeenCalled();
  });

  it.each([
    ["an Administrator", "alice"],
    ["a Storekeeper", "bob"],
  ])("returns 404 to %s for a path that cannot be decoded and does not log it", async (_who, name) => {
    await createEmployee(db, { username: "bob", password, role: "storekeeper" });
    const authorization = await logIn(app, name);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await request(app)
      .post("/employees/%zz/activate")
      .set("Authorization", authorization);

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Not Found" });
    expect(log).not.toHaveBeenCalled();
  });

  it("returns 401 without a token for a path that cannot be decoded", async () => {
    const res = await request(app).post("/employees/%zz/activate");

    expect(res.status).toBe(401);
  });

  it("still returns 500 for an unexpected error and logs it", async () => {
    const authorization = await logIn(app, "alice");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(db, "select").mockImplementation(() => {
      throw new Error("disk failure");
    });

    const res = await request(app).get("/employees").set("Authorization", authorization);

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "Internal Server Error" });
    expect(log).toHaveBeenCalledOnce();
  });
});
