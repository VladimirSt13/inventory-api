// Helpers shared by the CLI commands.
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { parseArgs } from "node:util";
import { EmployeeError, validatePassword } from "../employees/employee.js";

export function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** Shows errors that the operator can fix as a message; throws all others again. */
export function failWith(err: unknown): never {
  if (err instanceof EmployeeError) fail(err.message);
  if (/no such table/.test(String(err))) {
    fail("The database has no tables. Run `npm run db:migrate` first.");
  }
  throw err;
}

/**
 * Reads the arguments of a command that takes only a username. A username that starts
 * with "-" must come after "--", otherwise it looks like an option.
 * Returns null if the arguments do not have this shape.
 */
export function parseUsername(args: string[]): string | null {
  try {
    const { positionals } = parseArgs({ args, allowPositionals: true });
    return positionals.length === 1 ? positionals[0]! : null;
  } catch {
    return null;
  }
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

/** Asks for a new password twice with a hidden prompt. Exits if it cannot be used. */
export async function askNewPassword(prompt: string): Promise<string> {
  const [password, repeated] = await askHiddenTwice(prompt, "Repeat the password: ");
  if (password !== repeated) fail("The passwords do not match.");
  try {
    validatePassword(password);
  } catch (err) {
    failWith(err);
  }
  return password;
}
