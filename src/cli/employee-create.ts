// CLI: create an Employee with a permanent password and the given Role.
// Usage: npm run employee:create -- <username> --role administrator|storekeeper
import { parseArgs } from "node:util";
import { createDb } from "../db/client.js";
import { createEmployee, validateRole, validateUsername } from "../employees/employee.js";
import { askNewPassword, fail, failWith } from "./shared.js";

const USAGE =
  "Usage: npm run employee:create -- <username> --role administrator|storekeeper";

/** Returns null if the arguments do not have the shape of USAGE. */
function parseArguments(): { username: string; role: string } | null {
  try {
    const { values, positionals } = parseArgs({
      options: { role: { type: "string" } },
      allowPositionals: true,
    });
    if (positionals.length !== 1 || values.role === undefined) return null;
    return { username: positionals[0]!, role: values.role };
  } catch {
    return null;
  }
}

async function main() {
  const args = parseArguments();
  if (!args) fail(USAGE);
  const { username } = args;
  const role: string = args.role;

  try {
    validateUsername(username);
    validateRole(role);
  } catch (err) {
    failWith(err);
  }

  const password = await askNewPassword("Password: ");

  const db = createDb(process.env.DB_FILE ?? "./data/inventory.db");
  try {
    const employee = await createEmployee(db, { username, password, role });
    console.log(`Created Employee "${employee.username}" (id ${employee.id}, Role ${employee.role}).`);
  } catch (err) {
    failWith(err);
  } finally {
    db.$client.close();
  }
}

await main();
