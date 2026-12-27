// CLI: deactivate an Employee and end all their sessions.
// Usage: npm run employee:deactivate -- <username>
import { createDb } from "../db/client.js";
import { deactivateEmployee } from "../employees/employee.js";
import { fail, failWith, parseUsername } from "./shared.js";

function main() {
  const username = parseUsername(process.argv.slice(2));
  if (username === null) fail("Usage: npm run employee:deactivate -- <username>");

  const db = createDb(process.env.DB_FILE ?? "./data/inventory.db");
  try {
    const employee = deactivateEmployee(db, username);
    console.log(`Deactivated Employee "${employee.username}" (id ${employee.id}).`);
  } catch (err) {
    failWith(err);
  } finally {
    db.$client.close();
  }
}

main();
