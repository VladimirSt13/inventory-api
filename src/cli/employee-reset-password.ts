// CLI: reset the password of an Employee to a temporary one and end all their sessions.
// Usage: npm run employee:reset-password -- <username>
import { createDb } from "../db/client.js";
import { findEmployeeByUsername, resetPassword } from "../employees/employee.js";
import { askNewPassword, fail, failWith } from "./shared.js";

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 1 || args[0]!.startsWith("-")) {
    fail("Usage: npm run employee:reset-password -- <username>");
  }
  const username = args[0]!;

  const db = createDb(process.env.DB_FILE ?? "./data/inventory.db");
  try {
    // Before the prompt, so that nobody types a password for a misspelled username.
    const employee = findEmployeeByUsername(db, username);
    if (!employee) fail(`There is no Employee with the username "${username}".`);

    const password = await askNewPassword("New temporary password: ");
    await resetPassword(db, employee.id, password);
    console.log(`Reset the password of Employee "${employee.username}" (id ${employee.id}).`);
    console.log("The password is temporary: the Employee must change it after login.");
    if (!employee.active) console.log("The Employee is deactivated and still cannot log in.");
  } catch (err) {
    failWith(err);
  } finally {
    db.$client.close();
  }
}

await main();
