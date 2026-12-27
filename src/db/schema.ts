import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const employees = sqliteTable("employees", {
  id: integer().primaryKey({ autoIncrement: true }),
  // Stored lowercased, so the unique index makes usernames unique in any letter case.
  username: text().notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text({ enum: ["administrator", "storekeeper"] }).notNull(),
  active: integer({ mode: "boolean" }).notNull(),
  passwordChangeRequired: integer("password_change_required", { mode: "boolean" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
});

export const sessions = sqliteTable("sessions", {
  id: integer().primaryKey({ autoIncrement: true }),
  employeeId: integer("employee_id")
    .notNull()
    .references(() => employees.id),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  // Sliding: 7 days after the last refresh, never later than 30 days after createdAt.
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
});

export const refreshTokens = sqliteTable("refresh_tokens", {
  id: integer().primaryKey({ autoIncrement: true }),
  sessionId: integer("session_id")
    .notNull()
    .references(() => sessions.id),
  // SHA-256 of the token; the token itself is never stored.
  tokenHash: text("token_hash").notNull().unique(),
  issuedAt: integer("issued_at", { mode: "timestamp_ms" }).notNull(),
  usedAt: integer("used_at", { mode: "timestamp_ms" }),
});
