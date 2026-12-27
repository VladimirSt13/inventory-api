import { createApp } from "./app.js";
import { createDb } from "./db/client.js";

const port = Number(process.env.PORT ?? 3000);
const dbFile = process.env.DB_FILE ?? "./data/inventory.db";

const db = createDb(dbFile);
const server = createApp(db).listen(port, () => {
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
