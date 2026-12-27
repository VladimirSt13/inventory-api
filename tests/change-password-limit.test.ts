import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type { Db } from "../src/db/client.js";
import { createEmployee } from "../src/employees/employee.js";
import { createTestApp, createTestDb } from "./helpers.js";

const RIGHT = "correct horse";
const WRONG = "wrong password";
const NEW = "battery staple";

describe("rate limit of POST /auth/change-password", () => {
  let db: Db;
  let app: ReturnType<typeof createTestApp>;
  let alice: string;

  beforeEach(async () => {
    db = createTestDb();
    app = createTestApp(db);
    await createEmployee(db, { username: "alice", password: RIGHT, role: "administrator" });
    alice = await authorizationOf("alice");
  });

  afterEach(() => {
    vi.useRealTimers();
    db.$client.close();
  });

  function logIn(username: string, password = RIGHT) {
    return request(app).post("/auth/login").send({ username, password });
  }

  async function authorizationOf(username: string, password = RIGHT): Promise<string> {
    const res = await logIn(username, password);
    expect(res.status).toBe(200);
    return `Bearer ${res.body.accessToken}`;
  }

  function change(authorization: string, currentPassword: string, newPassword = NEW) {
    return request(app)
      .post("/auth/change-password")
      .set("Authorization", authorization)
      .send({ currentPassword, newPassword });
  }

  async function fail(authorization: string, times: number) {
    for (let i = 0; i < times; i++) {
      const res = await change(authorization, WRONG);
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: "Invalid current password" });
    }
  }

  it("blocks after 5 wrong current passwords, also for the right one and in another session", async () => {
    await fail(alice, 5);

    for (const authorization of [alice, await authorizationOf("alice")]) {
      const res = await change(authorization, RIGHT);
      expect(res.status).toBe(429);
      expect(res.body).toEqual({ error: "Too Many Requests" });
    }
    expect((await logIn("alice")).status).toBe(200);
  });

  it("checks at most 5 parallel wrong passwords", async () => {
    const results = await Promise.all(Array.from({ length: 12 }, () => change(alice, WRONG)));

    const statuses = results.map((res) => res.status).sort();
    expect(statuses).toEqual([...Array(5).fill(400), ...Array(7).fill(429)]);
  });

  it("allows a change again 15 minutes after the failures", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    await fail(alice, 5);

    vi.setSystemTime(Date.now() + 15 * 60 * 1000 - 1000);
    expect((await change(await authorizationOf("alice"), RIGHT)).status).toBe(429);
    vi.setSystemTime(Date.now() + 1000);
    expect((await change(await authorizationOf("alice"), RIGHT)).status).toBe(200);
  });

  it("clears the failures after a successful change", async () => {
    await fail(alice, 4);
    const res = await change(alice, RIGHT);
    expect(res.status).toBe(200);

    await fail(`Bearer ${res.body.accessToken}`, 5);
  });

  it("neither counts nor clears failures for a new password that breaks the rules", async () => {
    await fail(alice, 4);
    for (let i = 0; i < 3; i++) expect((await change(alice, WRONG, "short")).status).toBe(400);

    await fail(alice, 1);
    expect((await change(alice, RIGHT)).status).toBe(429);
  });

  it("does not affect login, other Employees or the count of failed logins", async () => {
    await createEmployee(db, { username: "bob", password: RIGHT, role: "storekeeper" });
    const bob = await authorizationOf("bob");
    await fail(alice, 5);
    for (let i = 0; i < 5; i++) await logIn("bob", WRONG);

    expect((await logIn("alice")).status).toBe(200);
    expect((await logIn("bob")).status).toBe(429);
    expect((await change(bob, RIGHT)).status).toBe(200);
  });
});
