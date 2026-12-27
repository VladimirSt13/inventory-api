import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type { Db } from "../src/db/client.js";
import { createEmployee, resetPassword } from "../src/employees/employee.js";
import { createTestApp, createTestDb } from "./helpers.js";

type App = ReturnType<typeof createTestApp>;

const RIGHT = "correct horse";
const WRONG = "wrong password";

function logIn(app: App, username: string, password: string) {
  return request(app).post("/auth/login").send({ username, password });
}

async function failLogins(app: App, username: string, times: number) {
  for (let i = 0; i < times; i++) {
    expect((await logIn(app, username, WRONG)).status).toBe(401);
  }
}

describe("sign-in rate limit", () => {
  let db: Db;
  let app: App;

  beforeEach(async () => {
    db = createTestDb();
    app = createTestApp(db);
    await createEmployee(db, { username: "alice", password: RIGHT, role: "administrator" });
  });

  afterEach(() => {
    vi.useRealTimers();
    db.$client.close();
  });

  it("blocks login after 5 failed logins, even with the right password", async () => {
    await failLogins(app, "alice", 5);

    for (const password of [WRONG, RIGHT]) {
      const res = await logIn(app, "alice", password);
      expect(res.status).toBe(429);
      expect(res.body).toEqual({ error: "Too Many Requests" });
    }
  });

  it("answers at most 5 parallel wrong logins with 401", async () => {
    const results = await Promise.all(
      Array.from({ length: 12 }, () => logIn(app, "alice", WRONG)),
    );

    const statuses = results.map((res) => res.status).sort();
    expect(statuses).toEqual([...Array(5).fill(401), ...Array(7).fill(429)]);
  });

  it("does not block parallel logins with the right password", async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, () => logIn(app, "alice", RIGHT)),
    );

    expect(results.map((res) => res.status)).toEqual(Array(8).fill(200));
  });

  it("allows login again 15 minutes after the failed logins", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-01-01T10:00:00Z") });
    await failLogins(app, "alice", 5);

    vi.setSystemTime(new Date("2026-01-01T10:14:59Z"));
    expect((await logIn(app, "alice", RIGHT)).status).toBe(429);

    vi.setSystemTime(new Date("2026-01-01T10:15:00Z"));
    expect((await logIn(app, "alice", RIGHT)).status).toBe(200);
  });

  it("counts failures in any 15 minutes, not in fixed periods", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-01-01T10:00:00Z") });
    await failLogins(app, "alice", 1);
    vi.setSystemTime(new Date("2026-01-01T10:14:00Z"));
    await failLogins(app, "alice", 3);

    // The first failure is out of the window now, the other three are not.
    vi.setSystemTime(new Date("2026-01-01T10:16:00Z"));
    await failLogins(app, "alice", 2);
    expect((await logIn(app, "alice", RIGHT)).status).toBe(429);
  });

  it("clears the failed logins after a successful login", async () => {
    await failLogins(app, "alice", 4);
    expect((await logIn(app, "alice", RIGHT)).status).toBe(200);

    await failLogins(app, "alice", 4);
    expect((await logIn(app, "alice", RIGHT)).status).toBe(200);
  });

  // resetPassword is the function the CLI command `employee:reset-password` calls.
  it("lets the Employee log in with the new password after a reset from the CLI", async () => {
    await failLogins(app, "alice", 5);
    expect((await logIn(app, "alice", RIGHT)).status).toBe(429);

    await resetPassword(db, 1, "temporary one");

    await failLogins(app, "alice", 4);
    expect((await logIn(app, "alice", "temporary one")).status).toBe(200);
  });

  it("counts failed logins of one username in any letter case", async () => {
    await failLogins(app, "alice", 3);
    await failLogins(app, "ALICE", 2);

    expect((await logIn(app, "Alice", RIGHT)).status).toBe(429);
  });

  it("counts failed logins for an unknown username", async () => {
    await failLogins(app, "nobody", 5);

    expect((await logIn(app, "nobody", WRONG)).status).toBe(429);
  });

  it("does not block other usernames or other app instances", async () => {
    await createEmployee(db, { username: "bob", password: RIGHT, role: "administrator" });
    await failLogins(app, "alice", 5);

    expect((await logIn(app, "bob", RIGHT)).status).toBe(200);
    expect((await logIn(createTestApp(db), "alice", RIGHT)).status).toBe(200);
  });

  it("does not limit login with a refresh token", async () => {
    const { refreshToken } = (await logIn(app, "alice", RIGHT)).body;
    await failLogins(app, "alice", 5);

    const res = await request(app).post("/auth/login").send({ refreshToken });
    expect(res.status).toBe(200);
  });
});
