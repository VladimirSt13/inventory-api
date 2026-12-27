import { type Response, Router } from "express";
import type { Db } from "../db/client.js";
import {
  activateEmployee,
  deactivateEmployee,
  type Employee,
  findEmployeeById,
  LastAdministratorError,
  listEmployees,
} from "../employees/employee.js";

/** Management of Employees. No route is marked, so all are for Administrators only. */
export function employeesRouter(db: Db) {
  const router = Router();

  router.get("/employees", (_req, res) => {
    res.status(200).json(listEmployees(db));
  });

  /** The Employee named by `:id`. Answers 404 and returns null if there is none. */
  function findOr404(id: string, res: Response): Employee | null {
    const employee = /^\d+$/.test(id) ? findEmployeeById(db, Number(id)) : undefined;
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

  return router;
}
