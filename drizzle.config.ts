import { existsSync } from "node:fs";
import { defineConfig } from "drizzle-kit";

// drizzle-kit does not get the --env-file-if-exists flag, so load .env here.
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  dialect: "sqlite",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DB_FILE ?? "./data/inventory.db",
  },
});
