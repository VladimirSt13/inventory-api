import { createApp } from "./app.js";
import { readJwtSecret } from "./config.js";
import { createDb } from "./db/client.js";

const port = Number(process.env.PORT ?? 3000);
const dbFile = process.env.DB_FILE ?? "./data/inventory.db";

let jwtSecret: string;
try {
  jwtSecret = readJwtSecret(process.env);
} catch (err) {
  console.error(`Cannot start: ${(err as Error).message}`);
  process.exit(1);
}

const db = createDb(dbFile);
const server = createApp(db, { jwtSecret }).listen(port, () => {
  console.log(`inventory-api listening on port ${port}`);
});

function shutdown() {
  server.close(() => {
    db.$client.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
