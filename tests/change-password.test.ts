import type { BinaryLike, ScryptOptions } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import request from "supertest";
import type { Db } from "../src/db/client.js";
import { createEmployee, resetPassword } from "../src/employees/employee.js";
import { createTestApp, createTestDb } from "./helpers.js";

type ScryptCallback = (err: Error | null, derivedKey: Buffer) => void;
type App = ReturnType<typeof createTestApp>;

// Lets a test hold the result of one password hash, to fix the order of concurrent requests.
const hashing = vi.hoisted(() => ({
  hold: undefined as ((release: () => void) => void) | undefined,
}));

vi.mock("node:crypto", async (importOriginal) => {
  const original = await importOriginal<typeof import("node:crypto")>();
  const scrypt = (
    password: BinaryLike,
    salt: BinaryLike,
    keylen: number,
    options: ScryptOptions,
    callback: ScryptCallback,
  ) => {
    const hold = hashing.hold;
    hashing.hold = undefined;
    original.scrypt(password, salt, keylen, options, (err, key) => {
      const finish = () => callback(err, key);
      if (hold) hold(finish);
      else finish();
    });
  };
  return { ...original, scrypt };
});

/** Resolves when the next hash is computed; call the result to deliver it. */
function holdNextHash(): Promise<() => void> {
  return new Promise((resolve) => {
    hashing.hold = resolve;
  });
}

const OLD_PASSWORD = "correct horse";
const NEW_PASSWORD = "battery staple";

function logInWithPassword(app: App, password: string) {
  return request(app).post("/auth/login").send({ username: "alice", password });
}

async function startSession(app: App) {
  const res = await logInWithPassword(app, OLD_PASSWORD);
  expect(res.status).toBe(200);
  return res.body as { accessToken: string; refreshToken: string };
}

function logInWithRefreshToken(app: App, refreshToken: string) {
  return request(app).post("/auth/login").send({ refreshToken });
}

function changePassword(
  app: App,
  accessToken: string,
  body: object = { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD },
) {
  return request(app)
    .post("/auth/change-password")
    .set("Authorization", `Bearer ${accessToken}`)
    .send(body);
}

describe("POST /auth/change-password", () => {
  let db: Db;
  let app: App;
  let aliceId: number;

  beforeEach(async () => {
    db = createTestDb();
    app = createTestApp(db);
    aliceId = (
      await createEmployee(db, { username: "alice", password: OLD_PASSWORD, role: "administrator" })
    ).id;
  });

  afterEach(() => {
    vi.useRealTimers();
    db.$client.close();
  });

  it("returns a new token pair that works", async () => {
    const session = await startSession(app);

    const res = await changePassword(app, session.accessToken);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      accessToken: expect.any(String),
      accessTokenExpiresAt: expect.any(String),
      refreshToken: expect.any(String),
      refreshTokenExpiresAt: expect.any(String),
      passwordChangeRequired: false,
    });
    const me = await request(app)
      .get("/auth/me")
      .set("Authorization", `Bearer ${res.body.accessToken}`);
    expect(me.status).toBe(200);
    expect((await logInWithRefreshToken(app, res.body.refreshToken)).status).toBe(200);
  });

  it("ends all other sessions of the Employee", async () => {
    const others = [await startSession(app), await startSession(app)];
    const current = await startSession(app);

    expect((await changePassword(app, current.accessToken)).status).toBe(200);

    for (const other of others) {
      const res = await logInWithRefreshToken(app, other.refreshToken);
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ error: "Invalid refresh token" });
    }
  });

  it("keeps the sessions of other Employees working", async () => {
    await createEmployee(db, {
      username: "bob",
      password: "bobs password",
      role: "storekeeper",
    });
    const bob = await request(app)
      .post("/auth/login")
      .send({ username: "bob", password: "bobs password" });
    const { accessToken } = await startSession(app);

    expect((await changePassword(app, accessToken)).status).toBe(200);

    expect((await logInWithRefreshToken(app, bob.body.refreshToken)).status).toBe(200);
  });

  it("is open to a Storekeeper", async () => {
    await createEmployee(db, {
      username: "bob",
      password: "bobs password",
      role: "storekeeper",
    });
    const bob = await request(app)
      .post("/auth/login")
      .send({ username: "bob", password: "bobs password" });

    const res = await changePassword(app, bob.body.accessToken, {
      currentPassword: "bobs password",
      newPassword: NEW_PASSWORD,
    });

    expect(res.status).toBe(200);
  });

  it("replaces the old password with the new one", async () => {
    const { accessToken } = await startSession(app);
    expect((await changePassword(app, accessToken)).status).toBe(200);

    expect((await logInWithPassword(app, OLD_PASSWORD)).status).toBe(401);
    expect((await logInWithPassword(app, NEW_PASSWORD)).status).toBe(200);
  });

  it("treats the previous refresh token of the current session as used", async () => {
    const session = await startSession(app);
    const changed = await changePassword(app, session.accessToken);
    expect(changed.status).toBe(200);

    const reuse = await logInWithRefreshToken(app, session.refreshToken);
    expect(reuse.status).toBe(401);
    expect(reuse.body).toEqual({ error: "Invalid refresh token" });
    // Reuse revokes the whole session, as after a refresh.
    expect((await logInWithRefreshToken(app, changed.body.refreshToken)).status).toBe(401);
  });

  it("returns 400 Invalid current password and changes nothing for a wrong one", async () => {
    const session = await startSession(app);

    const res = await changePassword(app, session.accessToken, {
      currentPassword: "wrong password",
      newPassword: NEW_PASSWORD,
    });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Invalid current password" });
    expect((await logInWithPassword(app, OLD_PASSWORD)).status).toBe(200);
    expect((await logInWithRefreshToken(app, session.refreshToken)).status).toBe(200);
  });

  it.each([
    ["no fields", {}],
    ["no current password", { newPassword: NEW_PASSWORD }],
    ["no new password", { currentPassword: OLD_PASSWORD }],
    ["a field of a wrong type", { currentPassword: OLD_PASSWORD, newPassword: 1234567890 }],
    ["an extra field", { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD, extra: "x" }],
    ["a list", [OLD_PASSWORD, NEW_PASSWORD]],
    ["a new password of 7 characters", { currentPassword: OLD_PASSWORD, newPassword: "1234567" }],
  ])("returns 400 Bad Request for a body with %s", async (_name, body) => {
    const { accessToken } = await startSession(app);

    const res = await changePassword(app, accessToken, body);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Bad Request" });
    expect((await logInWithPassword(app, OLD_PASSWORD)).status).toBe(200);
  });

  it("returns 401 Unauthorized without a token", async () => {
    const res = await request(app)
      .post("/auth/change-password")
      .send({ currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD });

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Unauthorized" });
  });

  it("returns 401 Unauthorized and changes nothing after logout", async () => {
    const ended = await startSession(app);
    const other = await startSession(app);
    await request(app).post("/auth/logout").set("Authorization", `Bearer ${ended.accessToken}`);

    const res = await changePassword(app, ended.accessToken);

    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Unauthorized" });
    expect((await logInWithPassword(app, OLD_PASSWORD)).status).toBe(200);
    expect((await logInWithRefreshToken(app, other.refreshToken)).status).toBe(200);
  });

  it("clears the password change required flag", async () => {
    await resetPassword(db, aliceId, OLD_PASSWORD);
    const session = await startSession(app);

    const res = await changePassword(app, session.accessToken);

    expect(res.status).toBe(200);
    expect(res.body.passwordChangeRequired).toBe(false);
    const login = await logInWithPassword(app, NEW_PASSWORD);
    expect(login.body.passwordChangeRequired).toBe(false);
  });

  it("never moves the session expiry later than 30 days after the login with a password", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T10:00:00.000Z"));
    let session = await startSession(app);
    for (const day of ["07", "13", "19", "25"]) {
      vi.setSystemTime(new Date(`2026-01-${day}T10:00:00.000Z`));
      const res = await logInWithRefreshToken(app, session.refreshToken);
      expect(res.status).toBe(200);
      session = res.body;
    }

    const res = await changePassword(app, session.accessToken);

    expect(res.status).toBe(200);
    expect(res.body.refreshTokenExpiresAt).toBe("2026-01-31T10:00:00.000Z");
  });

  it("lets only one of two concurrent changes in the same session succeed", async () => {
    const { accessToken } = await startSession(app);

    const results = await Promise.all([
      changePassword(app, accessToken),
      changePassword(app, accessToken),
    ]);

    expect(results.map((res) => res.status).sort()).toEqual([200, 400]);
    expect(results.find((res) => res.status === 400)!.body).toEqual({
      error: "Invalid current password",
    });
  });

  it("rejects a sign-in with the old password that finishes after the change", async () => {
    const { accessToken } = await startSession(app);
    const held = holdNextHash();
    const login = logInWithPassword(app, OLD_PASSWORD).then((res) => res);
    const release = await held;

    expect((await changePassword(app, accessToken)).status).toBe(200);
    release();

    const res = await login;
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Invalid credentials" });
  });

  it("does not overwrite a password reset that finishes during the change", async () => {
    const { accessToken } = await startSession(app);
    const held = holdNextHash();
    const change = changePassword(app, accessToken).then((res) => res);
    const release = await held;

    await resetPassword(db, aliceId, "temporary one");
    release();

    expect((await change).status).toBe(401);
    expect((await logInWithPassword(app, NEW_PASSWORD)).status).toBe(401);
    const login = await logInWithPassword(app, "temporary one");
    expect(login.status).toBe(200);
    expect(login.body.passwordChangeRequired).toBe(true);
  });
});
