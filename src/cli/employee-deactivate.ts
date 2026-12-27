// CLI: deactivate an Employee and end all their sessions.
// Usage: npm run employee:deactivate -- <username>
import { createDb } from "../db/client.js";
import { deactivateEmployee, EmployeeError } from "../employees/employee.js";
import { parseUsername } from "./shared.js";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function main() {
  const username = parseUsername(process.argv.slice(2));
  if (username === null) fail("Usage: npm run employee:deactivate -- <username>");

  const db = createDb(process.env.DB_FILE ?? "./data/inventory.db");
  try {
    const employee = deactivateEmployee(db, username);
    console.log(`Deactivated Employee "${employee.username}" (id ${employee.id}).`);
  } catch (err) {
    if (err instanceof EmployeeError) fail(err.message);
    if (/no such table/.test(String(err))) {
      fail("The database has no tables. Run `npm run db:migrate` first.");
    }
    throw err;
  } finally {
    db.$client.close();
  }
}

main();
