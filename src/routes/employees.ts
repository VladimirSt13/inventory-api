import { Router } from "express";
import type { Db } from "../db/client.js";
import {
  changeRole,
  LastAdministratorError,
  listEmployees,
  type Role,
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

/** Management of Employees. No route is marked, so all are for Administrators only. */
export function employeesRouter(db: Db) {
  const router = Router();

  router.get("/employees", (_req, res) => {
    res.status(200).json(listEmployees(db));
  });

  router.patch("/employees/:id", (req, res) => {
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

  return router;
}
