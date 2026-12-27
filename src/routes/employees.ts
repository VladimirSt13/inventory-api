import express, { type Response, Router } from "express";
import type { PasswordAttemptLimiter } from "../auth/password-attempt-limiter.js";
import type { Db } from "../db/client.js";
import {
  activateEmployee,
  changeRole,
  createEmployee,
  deactivateEmployee,
  type Employee,
  EmployeeError,
  findEmployeeById,
  isRole,
  LastAdministratorError,
  listEmployees,
  resetPassword,
  type Role,
  UsernameTakenError,
  validateRole,
} from "../employees/employee.js";
import { hasExactKeys } from "./request-body.js";

/** Returns null if the text is not a possible id, so that the caller can answer 404. */
function parseId(text: string): number | null {
  const id = /^[1-9]\d*$/.test(text) ? Number(text) : NaN;
  return Number.isSafeInteger(id) ? id : null;
}

/** The body must be exactly `{role}` with a known Role. */
function parseRoleBody(body: unknown): Role | null {
  return hasExactKeys(body, ["role"]) && isRole(body.role) ? body.role : null;
}

/** The body must be exactly `{username, password, role}`, all strings. */
function parseNewEmployeeBody(
  body: unknown,
): { username: string; password: string; role: string } | null {
  if (!hasExactKeys(body, ["username", "password", "role"])) return null;
  const { username, password, role } = body;
  return typeof username === "string" && typeof password === "string" && typeof role === "string"
    ? { username, password, role }
    : null;
}

/** The body must be exactly `{password}` with a string. */
function parsePasswordBody(body: unknown): string | null {
  return hasExactKeys(body, ["password"]) && typeof body.password === "string"
    ? body.password
    : null;
}

/** The Employee as the API shows it. */
function toResponseBody({ id, username, role, active }: Employee) {
  return { id, username, role, active };
}

/** Management of Employees. No route is marked, so all are for Administrators only. */
export function employeesRouter(
  db: Db,
  limiters: { loginLimiter: PasswordAttemptLimiter; changePasswordLimiter: PasswordAttemptLimiter },
) {
  const router = Router();

  router.get("/employees", (_req, res) => {
    res.status(200).json(listEmployees(db));
  });

  router.post("/employees", express.json(), async (req, res) => {
    const input = parseNewEmployeeBody(req.body);
    if (!input) {
      res.status(400).json({ error: "Bad Request" });
      return;
    }
    const { username, password, role } = input;
    try {
      validateRole(role);
      const employee = await createEmployee(db, {
        username,
        password,
        role,
        temporaryPassword: true,
      });
      res.status(201).json(toResponseBody(employee));
    } catch (err) {
      if (!(err instanceof EmployeeError)) throw err;
      if (err instanceof UsernameTakenError) {
        res.status(409).json({ error: "Username taken" });
      } else {
        res.status(400).json({ error: "Bad Request" });
      }
    }
  });

  router.patch("/employees/:id", express.json(), (req, res) => {
    const role = parseRoleBody(req.body);
    if (!role) {
      res.status(400).json({ error: "Bad Request" });
      return;
    }
    const employee = findOr404(req.params.id, res);
    if (!employee) return;
    if (employee.id === req.auth!.employeeId) {
      res.status(409).json({ error: "Cannot change own role" });
      return;
    }
    try {
      // Not undefined: the Employee was found above, and records are never deleted.
      res.status(200).json(toResponseBody(changeRole(db, employee.id, role)!));
    } catch (err) {
      if (!(err instanceof LastAdministratorError)) throw err;
      res.status(409).json({ error: "Cannot remove last Administrator" });
    }
  });

  /** The Employee named by `:id`. Answers 404 and returns null if there is none. */
  function findOr404(id: string, res: Response): Employee | null {
    const parsed = parseId(id);
    const employee = parsed === null ? undefined : findEmployeeById(db, parsed);
    if (!employee) res.status(404).json({ error: "Not Found" });
    return employee ?? null;
  }

  router.post("/employees/:id/deactivate", (req, res) => {
    const employee = findOr404(req.params.id, res);
    if (!employee) return;
    if (employee.id === req.auth!.employeeId) {
      res.status(409).json({ error: "Cannot deactivate self" });
      return;
    }
    try {
      deactivateEmployee(db, employee.username);
    } catch (err) {
      if (!(err instanceof LastAdministratorError)) throw err;
      res.status(409).json({ error: "Cannot remove last Administrator" });
      return;
    }
    res.status(204).end();
  });

  router.post("/employees/:id/activate", (req, res) => {
    const employee = findOr404(req.params.id, res);
    if (!employee) return;
    activateEmployee(db, employee.username);
    res.status(204).end();
  });

  router.post("/employees/:id/reset-password", express.json(), async (req, res) => {
    const password = parsePasswordBody(req.body);
    if (password === null) {
      res.status(400).json({ error: "Bad Request" });
      return;
    }
    const employee = findOr404(req.params.id, res);
    if (!employee) return;
    try {
      await resetPassword(db, employee.id, password);
    } catch (err) {
      if (!(err instanceof EmployeeError)) throw err;
      res.status(400).json({ error: "Bad Request" });
      return;
    }
    // The failures were about the old password; the Employee must be able to use the new one.
    limiters.loginLimiter.clear(employee.username);
    limiters.changePasswordLimiter.clear(String(employee.id));
    res.status(204).end();
  });

  return router;
}
