import { and, eq, ne } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { employees } from "../db/schema.js";
import { endAllSessions } from "../sessions/session.js";
import { hashPassword, verifyPassword } from "./password.js";

export type Role = "administrator" | "storekeeper";

export type Employee = {
  id: number;
  username: string;
  role: Role;
  active: boolean;
  passwordChangeRequired: boolean;
};

/** A rule of the Employee module was broken. The message is safe to show to the caller. */
export class EmployeeError extends Error {
  override name = "EmployeeError";
}

/** Another Employee, active or deactivated, already has this username. */
export class UsernameTakenError extends EmployeeError {
  override name = "UsernameTakenError";

  constructor(username: string) {
    super(`Username "${username}" is taken.`);
  }
}

/** The change would leave no active Administrator. */
export class LastAdministratorError extends EmployeeError {
  override name = "LastAdministratorError";

  constructor() {
    super("At least one active Administrator must remain.");
  }
}

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];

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
    active: row.active,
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

export function isRole(value: unknown): value is Role {
  return value === "administrator" || value === "storekeeper";
}

export function validateRole(role: string): asserts role is Role {
  if (!isRole(role)) {
    throw new EmployeeError("Role must be 'administrator' or 'storekeeper'.");
  }
}

export function validatePassword(password: string): void {
  // Count code points, not UTF-16 units, so that one emoji is one character.
  if ([...password].length < MIN_PASSWORD_LENGTH) {
    throw new EmployeeError(`Password must have at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
}

/**
 * Creates an Employee. The password is permanent unless `temporaryPassword` is true.
 * Throws UsernameTakenError if the username is taken in any letter case.
 */
export async function createEmployee(
  db: Db,
  input: { username: string; password: string; role: Role; temporaryPassword?: boolean },
): Promise<Employee> {
  validateUsername(input.username);
  validatePassword(input.password);
  const username = input.username.toLowerCase();

  const taken = new UsernameTakenError(username);
  if (findByUsername(db, username)) throw taken;

  const passwordHash = await hashPassword(input.password);
  try {
    const row = db
      .insert(employees)
      .values({
        username,
        passwordHash,
        role: input.role,
        active: true,
        passwordChangeRequired: input.temporaryPassword ?? false,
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

export function findEmployeeByUsername(db: Db, username: string): Employee | undefined {
  const row = findByUsername(db, username);
  return row ? toEmployee(row) : undefined;
}

/**
 * Names the current password of a username for counting wrong attempts. Every reset or
 * change of the password gives another name, also one made by another process (the CLI),
 * so failures with the old password do not block the new one. For use in memory only.
 */
export function passwordAttemptKey(db: Db, username: string): string {
  return `${username.toLowerCase()}:${findByUsername(db, username)?.passwordHash ?? ""}`;
}

/** Whether the Employee is an active Administrator now, whatever their access token says. */
export function isActiveAdministrator(db: Db, id: number): boolean {
  const employee = findEmployeeById(db, id);
  return employee !== undefined && employee.active && employee.role === "administrator";
}

/** All Employees, Deactivated Employees included, in the order they were created. */
export function listEmployees(db: Db) {
  return db
    .select({
      id: employees.id,
      username: employees.username,
      role: employees.role,
      active: employees.active,
    })
    .from(employees)
    .orderBy(employees.id)
    .all();
}

/**
 * Reads the Employee whose password was verified. Returns null if the Employee has been
 * deactivated or the password has changed since then.
 */
export type ReadVerifiedEmployee = () => Employee | null;

/**
 * Returns null if the username and password do not match. A Deactivated Employee also gets
 * null, after the same password check, so that the response time does not show the
 * difference.
 *
 * Otherwise returns a function that reads the Employee. Another process (the CLI) can
 * change the Employee at any time, so call it in the transaction that starts the session.
 */
export async function verifyCredentials(
  db: Db,
  username: string,
  password: string,
): Promise<ReadVerifiedEmployee | null> {
  const row = findByUsername(db, username);
  if (!row) {
    await verifyPassword(password, DUMMY_HASH);
    return null;
  }
  if (!(await verifyPassword(password, row.passwordHash))) return null;
  // Deactivation and a change of the password have already ended the sessions, so no new
  // one may start. The salt makes every hash different, also for the same password.
  const verified = () => {
    const current = findByUsername(db, username);
    return current?.active && current.passwordHash === row.passwordHash
      ? toEmployee(current)
      : null;
  };
  return verified() && verified;
}

/**
 * Checks the current password of an Employee and hashes the new one. Returns null if the
 * current password is wrong, otherwise a function that saves the new password.
 *
 * Hashing is async and a database transaction is not, so the caller runs the returned
 * function inside its transaction. It returns null, and saves nothing, if the password
 * changed after the check.
 *
 * Throws EmployeeError if the current password is temporary and the new one is the same:
 * the person who set a temporary password must not know the one in use.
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
  if (row.passwordChangeRequired && newPassword === currentPassword) {
    throw new EmployeeError("The new password must differ from the temporary password.");
  }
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

/**
 * Replaces the password of an Employee with a temporary one and ends all their sessions.
 * Access tokens that were already issued stay valid until they expire (ADR 0001).
 * Returns undefined if the id is unknown. A Deactivated Employee stays deactivated.
 */
export async function resetPassword(
  db: Db,
  employeeId: number,
  temporaryPassword: string,
): Promise<Employee | undefined> {
  validatePassword(temporaryPassword);
  const passwordHash = await hashPassword(temporaryPassword);
  return db.transaction(
    (tx) => {
      const row = tx
        .update(employees)
        .set({ passwordHash, passwordChangeRequired: true })
        .where(eq(employees.id, employeeId))
        .returning()
        .get();
      if (!row) return undefined;
      endAllSessions(db, row.id);
      return toEmployee(row);
    },
    { behavior: "immediate" },
  );
}

/**
 * Call it in the transaction that takes the Role Administrator or the active state from
 * an active Administrator. Throws if there is no other active Administrator.
 */
function requireAnotherActiveAdministrator(tx: Transaction, employeeId: number): void {
  const other = tx
    .select({ id: employees.id })
    .from(employees)
    .where(
      and(
        eq(employees.role, "administrator"),
        eq(employees.active, true),
        ne(employees.id, employeeId),
      ),
    )
    .limit(1)
    .get();
  if (!other) throw new LastAdministratorError();
}

/**
 * Changes the Role of an Employee. Returns undefined if the id is unknown; throws
 * LastAdministratorError if no active Administrator would remain. Sessions continue, and
 * access tokens that were already issued carry the old Role until they expire (ADR 0001).
 */
export function changeRole(db: Db, employeeId: number, role: Role): Employee | undefined {
  // Immediate: takes the write lock before the read, so that no other process (the CLI)
  // can remove an Administrator between the check and the update.
  return db.transaction(
    (tx) => {
      const current = tx.select().from(employees).where(eq(employees.id, employeeId)).get();
      if (!current) return undefined;
      if (current.active && current.role === "administrator" && role !== "administrator") {
        requireAnotherActiveAdministrator(tx, employeeId);
      }
      tx.update(employees).set({ role }).where(eq(employees.id, employeeId)).run();
      return toEmployee({ ...current, role });
    },
    { behavior: "immediate" },
  );
}

/**
 * Deactivates an Employee and ends all their sessions; the record stays. Access tokens
 * that were already issued stay valid until they expire (ADR 0001). Succeeds also if the
 * Employee is already deactivated. Refuses the last active Administrator.
 */
export function deactivateEmployee(db: Db, username: string): Employee {
  // "immediate" takes the write lock before the check, so two processes cannot both see
  // another active Administrator and together deactivate the last two.
  return db.transaction(
    (tx) => {
      const row = findByUsername(db, username);
      if (!row) throw unknownUsername(username);
      if (row.active && row.role === "administrator") requireAnotherActiveAdministrator(tx, row.id);
      tx.update(employees).set({ active: false }).where(eq(employees.id, row.id)).run();
      endAllSessions(db, row.id);
      return toEmployee({ ...row, active: false });
    },
    { behavior: "immediate" },
  );
}

/**
 * Activates a Deactivated Employee. The password and its temporary state do not change,
 * and sessions from before the deactivation stay ended. Succeeds also if the Employee is
 * already active.
 */
export function activateEmployee(db: Db, username: string): Employee {
  const row = db
    .update(employees)
    .set({ active: true })
    .where(eq(employees.username, username.toLowerCase()))
    .returning()
    .get();
  if (!row) throw unknownUsername(username);
  return toEmployee(row);
}

export function unknownUsername(username: string): EmployeeError {
  return new EmployeeError(`There is no Employee with the username "${username}".`);
}
