import express, { type Response, Router } from "express";
import type { Db } from "../db/client.js";
import {
  activateEmployee,
  changeRole,
  createEmployee,
  deactivateEmployee,
  type Employee,
  EmployeeError,
  findEmployeeById,
  LastAdministratorError,
  listEmployees,
  resetPassword,
  type Role,
  UsernameTakenError,
  validateRole,
} from "../employees/employee.js";

/** Returns null if the text is not a possible id, so that the caller can answer 404. */
function parseId(text: string): number | null {
  const id = /^[1-9]\d*$/.test(text) ? Number(text) : NaN;
  return Number.isSafeInteger(id) ? id : null;
}

/** The body must be exactly `{role}` with a known Role. */
function parseRoleBody(body: unknown): Role | null {
  if (typeof body !== "object" || body === null || Object.keys(body).length !== 1) return null;
  const { role } = body as Record<string, unknown>;
  return role === "administrator" || role === "storekeeper" ? role : null;
}

/** The body must be exactly `{username, password, role}`, all strings. */
function parseNewEmployeeBody(
  body: unknown,
): { username: string; password: string; role: string } | null {
  if (typeof body !== "object" || body === null || Object.keys(body).length !== 3) return null;
  const { username, password, role } = body as Record<string, unknown>;
  return typeof username === "string" && typeof password === "string" && typeof role === "string"
    ? { username, password, role }
    : null;
}

/** The body must be exactly `{password}` with a string. */
function parsePasswordBody(body: unknown): string | null {
  if (typeof body !== "object" || body === null || Object.keys(body).length !== 1) return null;
  const { password } = body as Record<string, unknown>;
  return typeof password === "string" ? password : null;
}

/** Management of Employees. No route is marked, so all are for Administrators only. */
export function employeesRouter(db: Db) {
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
      res.status(201).json({
        id: employee.id,
        username: employee.username,
        role: employee.role,
        active: employee.active,
      });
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
    const id = parseId(req.params.id);
    if (id === req.auth!.employeeId) {
      res.status(409).json({ error: "Cannot change own role" });
      return;
    }
    try {
      const employee = id === null ? undefined : changeRole(db, id, role);
      if (!employee) {
        res.status(404).json({ error: "Not Found" });
        return;
      }
      const { username, active } = employee;
      res.status(200).json({ id: employee.id, username, role: employee.role, active });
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
    res.status(204).end();
  });

  return router;
}
