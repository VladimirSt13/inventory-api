import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Worker } from "node:worker_threads";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createDb, type Db } from "../src/db/client.js";
import { employees } from "../src/db/schema.js";
import { createEmployee } from "../src/employees/employee.js";
import { createTestApp, createTestDb } from "./helpers.js";

type App = ReturnType<typeof createTestApp>;

async function logInWithPassword(app: App) {
  const res = await request(app)
    .post("/auth/login")
    .send({ username: "alice", password: "correct horse" });
  expect(res.status).toBe(200);
  return res.body as { accessToken: string; refreshToken: string };
}

function logInWithRefreshToken(app: App, refreshToken: string) {
  return request(app).post("/auth/login").send({ refreshToken });
}

describe("POST /auth/login with a refresh token", () => {
  let db: Db;

  beforeEach(async () => {
    db = createTestDb();
    await createEmployee(db, { username: "alice", password: "correct horse", role: "administrator" });
  });

  afterEach(() => {
    vi.useRealTimers();
    db.$client.close();
  });

  it("returns a new token pair with a new refresh token", async () => {
    const app = createTestApp(db);
    const first = await logInWithPassword(app);

    const res = await logInWithRefreshToken(app, first.refreshToken);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      accessToken: expect.any(String),
      accessTokenExpiresAt: expect.any(String),
      refreshToken: expect.any(String),
      refreshTokenExpiresAt: expect.any(String),
      passwordChangeRequired: false,
    });
    expect(res.body.refreshToken).not.toBe(first.refreshToken);
    const me = await request(app)
      .get("/auth/me")
      .set("Authorization", `Bearer ${res.body.accessToken}`);
    expect(me.status).toBe(200);
  });

  it("revokes the session when a refresh token from two rotations ago is used again", async () => {
    const app = createTestApp(db);
    const first = await logInWithPassword(app);
    const second = (await logInWithRefreshToken(app, first.refreshToken)).body;
    const third = (await logInWithRefreshToken(app, second.refreshToken)).body;

    const reuse = await logInWithRefreshToken(app, first.refreshToken);
    expect(reuse.status).toBe(401);
    expect(reuse.body).toEqual({ error: "Invalid refresh token" });

    const newest = await logInWithRefreshToken(app, third.refreshToken);
    expect(newest.status).toBe(401);
    expect(newest.body).toEqual({ error: "Invalid refresh token" });
  });

  it("rejects a refresh token after it was used once", async () => {
    const app = createTestApp(db);
    const first = await logInWithPassword(app);
    await logInWithRefreshToken(app, first.refreshToken);

    const res = await logInWithRefreshToken(app, first.refreshToken);

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Invalid refresh token" });
  });

  it("reads the password change required flag from the database, not from the old token", async () => {
    const app = createTestApp(db);
    const first = await logInWithPassword(app);
    // No API sets the flag yet (ticket 06), so the test sets it in the database.
    db.update(employees).set({ passwordChangeRequired: true }).run();

    const res = await logInWithRefreshToken(app, first.refreshToken);

    expect(res.status).toBe(200);
    expect(res.body.passwordChangeRequired).toBe(true);
  });

  it("returns 401 Invalid refresh token for an unknown refresh token", async () => {
    const res = await logInWithRefreshToken(createTestApp(db), "unknown-token");

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Invalid refresh token" });
  });

  it("moves the session expiry to 7 days after each refresh", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T10:00:00.000Z"));
    const app = createTestApp(db);
    const first = await logInWithPassword(app);

    vi.setSystemTime(new Date("2026-01-07T10:00:00.000Z"));
    const second = await logInWithRefreshToken(app, first.refreshToken);
    expect(second.status).toBe(200);
    expect(second.body.refreshTokenExpiresAt).toBe("2026-01-14T10:00:00.000Z");

    vi.setSystemTime(new Date("2026-01-14T09:59:59.000Z"));
    const third = await logInWithRefreshToken(app, second.body.refreshToken);
    expect(third.status).toBe(200);
  });

  it("never moves the session expiry later than 30 days after the login with a password", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T10:00:00.000Z"));
    const app = createTestApp(db);
    let refreshToken = (await logInWithPassword(app)).refreshToken;

    // Refresh every 6 days: day 6, 12, 18, 24.
    for (const day of ["07", "13", "19", "25"]) {
      vi.setSystemTime(new Date(`2026-01-${day}T10:00:00.000Z`));
      const res = await logInWithRefreshToken(app, refreshToken);
      expect(res.status).toBe(200);
      refreshToken = res.body.refreshToken;
    }

    // Day 29: 7 more days would be day 36, so the expiry stops at day 30.
    vi.setSystemTime(new Date("2026-01-30T10:00:00.000Z"));
    const lastAllowed = await logInWithRefreshToken(app, refreshToken);
    expect(lastAllowed.status).toBe(200);
    expect(lastAllowed.body.refreshTokenExpiresAt).toBe("2026-01-31T10:00:00.000Z");

    vi.setSystemTime(new Date("2026-01-31T10:00:00.000Z"));
    const afterCap = await logInWithRefreshToken(app, lastAllowed.body.refreshToken);
    expect(afterCap.status).toBe(401);
    expect(afterCap.body).toEqual({ error: "Invalid refresh token" });
  });

  it("returns 401 Invalid refresh token 7 days after the last refresh", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T10:00:00.000Z"));
    const app = createTestApp(db);
    const first = await logInWithPassword(app);

    vi.setSystemTime(new Date("2026-01-08T10:00:00.000Z"));
    const res = await logInWithRefreshToken(app, first.refreshToken);

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Invalid refresh token" });
  });
});

// Stands for another process (the CLI) that writes to the database. It takes the write
// lock, reports it, and commits a moment after the refresh starts its transaction.
const LOCK_HOLDER = `
  const { parentPort, workerData } = require("node:worker_threads");
  const Database = require("better-sqlite3");
  const db = new Database(workerData.file);
  const signal = new Int32Array(workerData.signal);
  db.exec("begin immediate");
  parentPort.postMessage("locked");
  Atomics.wait(signal, 0, 0, 5000);
  Atomics.wait(signal, 1, 0, 100);
  db.exec("commit");
  db.close();
`;

describe("POST /auth/login with a refresh token while another process writes", () => {
  let dir: string;
  let db: Db;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "inventory-api-"));
    db = createDb(join(dir, "test.db"));
    migrate(db, { migrationsFolder: "./drizzle" });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    db.$client.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("waits for the write lock instead of failing", async () => {
    await createEmployee(db, { username: "alice", password: "correct horse", role: "administrator" });
    const app = createTestApp(db);
    const { refreshToken } = await logInWithPassword(app);

    const signal = new SharedArrayBuffer(8);
    const worker = new Worker(LOCK_HOLDER, {
      eval: true,
      workerData: { file: join(dir, "test.db"), signal },
    });
    const exited = new Promise((resolve) => worker.once("exit", resolve));
    await new Promise((resolve, reject) => {
      worker.once("message", resolve);
      worker.once("error", reject);
    });
    const transaction = db.transaction.bind(db);
    vi.spyOn(db, "transaction").mockImplementationOnce((...args) => {
      const flags = new Int32Array(signal);
      Atomics.store(flags, 0, 1);
      Atomics.notify(flags, 0);
      return transaction(...args);
    });

    const res = await logInWithRefreshToken(app, refreshToken);
    await exited;

    expect(res.status).toBe(200);
  });
});
