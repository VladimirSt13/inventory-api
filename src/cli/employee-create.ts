// CLI: create an Employee with a permanent password and the given Role.
// Usage: npm run employee:create -- <username> --role administrator|storekeeper
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { parseArgs } from "node:util";
import { createDb } from "../db/client.js";
import {
  createEmployee,
  EmployeeError,
  validatePassword,
  validateRole,
  validateUsername,
} from "../employees/employee.js";

const USAGE =
  "Usage: npm run employee:create -- <username> --role administrator|storekeeper";

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** Asks for two lines without echoing what is typed, so the password stays off screen. */
async function askHiddenTwice(first: string, second: string): Promise<[string, string]> {
  const muted = new Writable({ write: (_chunk, _encoding, done) => done() });
  const rl = createInterface({ input: process.stdin, output: muted, terminal: process.stdin.isTTY });
  rl.on("SIGINT", () => {
    rl.close();
    process.stdout.write("\n");
    process.exit(130);
  });
  // The iterator buffers lines, so piped input with both lines at once also works.
  const lines = rl[Symbol.asyncIterator]();
  const next = async (prompt: string) => {
    process.stdout.write(prompt);
    const line = await lines.next();
    process.stdout.write("\n");
    if (line.done) fail("No password given.");
    return line.value;
  };
  try {
    const a = await next(first);
    const b = await next(second);
    return [a, b];
  } finally {
    rl.close();
  }
}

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
    if (err instanceof EmployeeError) fail(err.message);
    throw err;
  }

  const [password, repeated] = await askHiddenTwice("Password: ", "Repeat the password: ");
  if (password !== repeated) fail("The passwords do not match.");
  try {
    validatePassword(password);
  } catch (err) {
    if (err instanceof EmployeeError) fail(err.message);
    throw err;
  }

  const db = createDb(process.env.DB_FILE ?? "./data/inventory.db");
  try {
    const employee = await createEmployee(db, { username, password, role });
    console.log(`Created Employee "${employee.username}" (id ${employee.id}, Role ${employee.role}).`);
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

await main();
