import { Router } from "express";
import type { Db } from "../db/client.js";
import { listEmployees } from "../employees/employee.js";

/** Management of Employees. No route is marked, so all are for Administrators only. */
export function employeesRouter(db: Db) {
  const router = Router();

  router.get("/employees", (_req, res) => {
    res.status(200).json(listEmployees(db));
  });

  return router;
}
