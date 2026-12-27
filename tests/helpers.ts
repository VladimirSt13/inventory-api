import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { createApp } from "../src/app.js";
import { createDb, type Db } from "../src/db/client.js";

export const testConfig = { jwtSecret: "test-secret-that-is-at-least-32-characters-long" };

export function createTestDb(): Db {
  const db = createDb(":memory:");
  migrate(db, { migrationsFolder: "./drizzle" });
  return db;
}

export function createTestApp(db: Db) {
  return createApp(db, testConfig);
}
