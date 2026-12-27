import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { employees } from "../db/schema.js";
import { hashPassword, verifyPassword } from "./password.js";

export type Role = "administrator" | "storekeeper";

export type Employee = {
  id: number;
  username: string;
  role: Role;
  passwordChangeRequired: boolean;
};

/** A rule of the Employee module was broken. The message is safe to show to the caller. */
export class EmployeeError extends Error {
  override name = "EmployeeError";
}

const USERNAME_PATTERN = /^[A-Za-z0-9._-]{3,32}$/;
const MIN_PASSWORD_LENGTH = 8;

// Hash of a random password that nobody knows. Verifying against it makes a sign-in
// with an unknown username take as long as one with a known username.
const DUMMY_HASH =
  "scrypt$16384$8$1$+PsxgZfC6HRtUzBlCFliMg==$hMzQFG3lgZkKs3qCf7l/Cxv/xlrYPA/s32XwIhz4U628zketg/vKb4aIyce0EKi4LeFypwMZWhKKSmhiomU25g==";

function toEmployee(row: typeof employees.$inferSelect): Employee {
  return {
    id: row.id,
    username: row.username,
    role: row.role,
    passwordChangeRequired: row.passwordChangeRequired,
  };
}

export function validateUsername(username: string): void {
  if (!USERNAME_PATTERN.test(username)) {
    throw new EmployeeError(
      "Username must be 3 to 32 characters: Latin letters, digits, '.', '_' or '-'.",
    );
  }
}

export function validatePassword(password: string): void {
  // Count code points, not UTF-16 units, so that one emoji is one character.
  if ([...password].length < MIN_PASSWORD_LENGTH) {
    throw new EmployeeError(`Password must have at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
}

/**
 * Creates an Employee with a permanent password. Until Roles are checked
 * (ticket 08), every Employee gets the Role Administrator.
 */
export async function createEmployee(
  db: Db,
  input: { username: string; password: string },
): Promise<Employee> {
  validateUsername(input.username);
  validatePassword(input.password);
  const username = input.username.toLowerCase();

  const taken = new EmployeeError(`Username "${username}" is taken.`);
  if (findByUsername(db, username)) throw taken;

  const passwordHash = await hashPassword(input.password);
  try {
    const row = db
      .insert(employees)
      .values({
        username,
        passwordHash,
        role: "administrator",
        active: true,
        passwordChangeRequired: false,
        createdAt: new Date(),
      })
      .returning()
      .get();
    return toEmployee(row);
  } catch (err) {
    // Another create with the same username finished while this one was hashing.
    if (isUniqueViolation(err)) throw taken;
    throw err;
  }
}

function isUniqueViolation(err: unknown): boolean {
  for (let e: unknown = err; e instanceof Error; e = e.cause) {
    if ((e as { code?: unknown }).code === "SQLITE_CONSTRAINT_UNIQUE") return true;
  }
  return false;
}

function findByUsername(db: Db, username: string) {
  return db
    .select()
    .from(employees)
    .where(eq(employees.username, username.toLowerCase()))
    .get();
}

export function findEmployeeById(db: Db, id: number): Employee | undefined {
  const row = db.select().from(employees).where(eq(employees.id, id)).get();
  return row ? toEmployee(row) : undefined;
}

/** Returns the Employee if the username and password match, otherwise null. */
export async function verifyCredentials(
  db: Db,
  username: string,
  password: string,
): Promise<Employee | null> {
  const row = findByUsername(db, username);
  if (!row) {
    await verifyPassword(password, DUMMY_HASH);
    return null;
  }
  if (!(await verifyPassword(password, row.passwordHash))) return null;
  // The password may have changed while this sign-in was hashing. Then the change has
  // already ended the sessions of the Employee, and the old password must not start one.
  const current = findByUsername(db, username);
  return current?.passwordHash === row.passwordHash ? toEmployee(current) : null;
}

/**
 * Checks the current password of an Employee and hashes the new one. Returns null if the
 * current password is wrong, otherwise a function that saves the new password.
 *
 * Hashing is async and a database transaction is not, so the caller runs the returned
 * function inside its transaction. It returns null, and saves nothing, if the password
 * changed after the check.
 */
export async function prepareOwnPasswordChange(
  db: Db,
  employeeId: number,
  currentPassword: string,
  newPassword: string,
): Promise<(() => Employee | null) | null> {
  validatePassword(newPassword);
  const row = db.select().from(employees).where(eq(employees.id, employeeId)).get();
  if (!row || !(await verifyPassword(currentPassword, row.passwordHash))) return null;
  const passwordHash = await hashPassword(newPassword);

  return () => {
    const updated = db
      .update(employees)
      .set({ passwordHash, passwordChangeRequired: false })
      .where(and(eq(employees.id, employeeId), eq(employees.passwordHash, row.passwordHash)))
      .returning()
      .get();
    return updated ? toEmployee(updated) : null;
  };
}
