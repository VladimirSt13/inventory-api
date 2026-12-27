import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull, ne } from "drizzle-orm";
import { jwtVerify, SignJWT } from "jose";
import type { Db } from "../db/client.js";
import { refreshTokens, sessions } from "../db/schema.js";
import {
  findEmployeeById,
  prepareOwnPasswordChange,
  type Employee,
  type Role,
  type VerifiedEmployee,
} from "../employees/employee.js";

const ACCESS_TOKEN_LIFETIME_MS = 15 * 60 * 1000;
const SESSION_IDLE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_MAX_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const ALGORITHM = "HS256";

export type TokenPair = {
  accessToken: string;
  accessTokenExpiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
  passwordChangeRequired: boolean;
};

/** What a valid access token says about the caller. */
export type AccessClaims = {
  employeeId: number;
  role: Role;
  sessionId: number;
  passwordChangeRequired: boolean;
};

export type ChangePasswordResult =
  | { ok: true; pair: TokenPair }
  | { ok: false; reason: "invalid current password" | "session ended" };

export function createSessions(db: Db, jwtSecret: string) {
  const key = new TextEncoder().encode(jwtSecret);

  async function issueAccessToken(employee: Employee, sessionId: number, now: Date) {
    // Whole seconds, because the JWT "exp" claim has no smaller unit.
    const expSeconds = Math.floor((now.getTime() + ACCESS_TOKEN_LIFETIME_MS) / 1000);
    const token = await new SignJWT({
      role: employee.role,
      sid: sessionId,
      passwordChangeRequired: employee.passwordChangeRequired,
    })
      .setProtectedHeader({ alg: ALGORITHM })
      .setSubject(String(employee.id))
      .setIssuedAt(Math.floor(now.getTime() / 1000))
      .setExpirationTime(expSeconds)
      .sign(key);
    return { token, expiresAt: new Date(expSeconds * 1000) };
  }

  /**
   * Replaces the refresh token of a session that has not ended and moves its expiry.
   * Run it inside a transaction.
   */
  function rotateRefreshToken(session: typeof sessions.$inferSelect, now: Date) {
    const refreshToken = randomBytes(32).toString("base64url");
    db.update(refreshTokens)
      .set({ usedAt: now })
      .where(and(eq(refreshTokens.sessionId, session.id), isNull(refreshTokens.usedAt)))
      .run();
    db.insert(refreshTokens)
      .values({ sessionId: session.id, tokenHash: hashToken(refreshToken), issuedAt: now })
      .run();
    const expiresAt = new Date(
      Math.min(
        now.getTime() + SESSION_IDLE_LIFETIME_MS,
        session.createdAt.getTime() + SESSION_MAX_LIFETIME_MS,
      ),
    );
    db.update(sessions).set({ expiresAt }).where(eq(sessions.id, session.id)).run();
    return { refreshToken, expiresAt };
  }

  return {
    /**
     * Starts a new session after a sign-in with a password. Returns null if the sign-in
     * is no longer valid: the Employee may have changed since the password was checked.
     */
    async start(verified: VerifiedEmployee): Promise<TokenPair | null> {
      const now = new Date();
      // At sign-in the 7-day window is inside the 30-day cap; the cap matters on refresh.
      const expiresAt = new Date(
        Math.min(now.getTime() + SESSION_IDLE_LIFETIME_MS, now.getTime() + SESSION_MAX_LIFETIME_MS),
      );
      const refreshToken = randomBytes(32).toString("base64url");

      // "immediate" takes the write lock before the Employee is read, so another process
      // changes the Employee either before the check or after the session exists. In the
      // second case endAllSessions finds the session.
      const result = db.transaction(
        (tx) => {
          const current = verified();
          if (!current) return null;
          const session = tx
            .insert(sessions)
            .values({ employeeId: current.id, createdAt: now, expiresAt })
            .returning()
            .get();
          tx.insert(refreshTokens)
            .values({ sessionId: session.id, tokenHash: hashToken(refreshToken), issuedAt: now })
            .run();
          return { sessionId: session.id, employee: current };
        },
        { behavior: "immediate" },
      );
      if (!result) return null;

      const access = await issueAccessToken(result.employee, result.sessionId, now);
      return {
        accessToken: access.token,
        accessTokenExpiresAt: access.expiresAt.toISOString(),
        refreshToken,
        refreshTokenExpiresAt: expiresAt.toISOString(),
        passwordChangeRequired: result.employee.passwordChangeRequired,
      };
    },

    /**
     * Continues a session with a refresh token and rotates it.
     * Returns null if the token is not valid.
     */
    async refresh(refreshToken: string): Promise<TokenPair | null> {
      const now = new Date();
      // Immediate: takes the write lock before the read. A transaction that starts with a
      // read fails at its first write, without waiting, if another process holds the lock.
      const result = db.transaction(
        (tx) => {
          const presented = tx
            .select()
            .from(refreshTokens)
            .where(eq(refreshTokens.tokenHash, hashToken(refreshToken)))
            .get();
          if (!presented) return null;
          const session = tx
            .select()
            .from(sessions)
            .where(eq(sessions.id, presented.sessionId))
            .get();
          if (!session || session.revokedAt || session.expiresAt <= now) return null;
          if (presented.usedAt) {
            // A used token is presented again: it may be stolen, so end the whole session.
            tx.update(sessions).set({ revokedAt: now }).where(eq(sessions.id, session.id)).run();
            return null;
          }
          const employee = findEmployeeById(db, session.employeeId);
          if (!employee?.active) return null;

          return { sessionId: session.id, employee, ...rotateRefreshToken(session, now) };
        },
        { behavior: "immediate" },
      );
      if (!result) return null;

      const access = await issueAccessToken(result.employee, result.sessionId, now);
      return {
        accessToken: access.token,
        accessTokenExpiresAt: access.expiresAt.toISOString(),
        refreshToken: result.refreshToken,
        refreshTokenExpiresAt: result.expiresAt.toISOString(),
        passwordChangeRequired: result.employee.passwordChangeRequired,
      };
    },

    /**
     * Changes the password of an Employee from one of their sessions. Ends their other
     * sessions and continues this one with a new token pair, as a refresh does.
     * Throws EmployeeError if the new password breaks the password rules.
     */
    async changePassword(
      caller: Pick<AccessClaims, "employeeId" | "sessionId">,
      currentPassword: string,
      newPassword: string,
    ): Promise<ChangePasswordResult> {
      const { employeeId, sessionId } = caller;
      const save = await prepareOwnPasswordChange(db, employeeId, currentPassword, newPassword);
      if (!save) return { ok: false, reason: "invalid current password" };

      const now = new Date();
      // Immediate: takes the write lock before the read, because the CLI can write to the
      // database from another process.
      const result = db.transaction(
        (tx) => {
          // The access token outlives its session (ADR 0001), but an ended session must not
          // get new tokens.
          const session = tx.select().from(sessions).where(eq(sessions.id, sessionId)).get();
          if (!session || session.revokedAt || session.expiresAt <= now) {
            return "session ended" as const;
          }
          const employee = save();
          if (!employee) return "invalid current password" as const;
          endAllSessions(db, employeeId, { exceptSessionId: sessionId });
          return { employee, ...rotateRefreshToken(session, now) };
        },
        { behavior: "immediate" },
      );
      if (typeof result === "string") return { ok: false, reason: result };

      const access = await issueAccessToken(result.employee, sessionId, now);
      return {
        ok: true,
        pair: {
          accessToken: access.token,
          accessTokenExpiresAt: access.expiresAt.toISOString(),
          refreshToken: result.refreshToken,
          refreshTokenExpiresAt: result.expiresAt.toISOString(),
          passwordChangeRequired: result.employee.passwordChangeRequired,
        },
      };
    },

    /**
     * Ends a session: its refresh token no longer works. Access tokens that were already
     * issued stay valid until they expire (ADR 0001). Does nothing if the session has ended.
     */
    end(sessionId: number): void {
      db.update(sessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)))
        .run();
    },

    /** Returns the claims of a valid access token, or null if it is invalid or expired. */
    async verifyAccessToken(token: string): Promise<AccessClaims | null> {
      try {
        // jose reads the current time from `new Date()`, so fake timers control expiry.
        const { payload } = await jwtVerify(token, key, { algorithms: [ALGORITHM] });
        const employeeId = Number(payload.sub);
        const { role, sid, passwordChangeRequired } = payload;
        if (
          !Number.isInteger(employeeId) ||
          (role !== "administrator" && role !== "storekeeper") ||
          typeof sid !== "number" ||
          typeof passwordChangeRequired !== "boolean" ||
          typeof payload.exp !== "number"
        ) {
          return null;
        }
        return { employeeId, role, sessionId: sid, passwordChangeRequired };
      } catch {
        return null;
      }
    },
  };
}

/**
 * Ends all sessions of an Employee, except the one named in the options. Needs no JWT
 * secret, so the CLI can use it. Access tokens that were already issued stay valid until
 * they expire (ADR 0001).
 */
export function endAllSessions(
  db: Db,
  employeeId: number,
  options: { exceptSessionId?: number } = {},
): void {
  const { exceptSessionId } = options;
  db.update(sessions)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(sessions.employeeId, employeeId),
        isNull(sessions.revokedAt),
        exceptSessionId === undefined ? undefined : ne(sessions.id, exceptSessionId),
      ),
    )
    .run();
}

export type Sessions = ReturnType<typeof createSessions>;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
