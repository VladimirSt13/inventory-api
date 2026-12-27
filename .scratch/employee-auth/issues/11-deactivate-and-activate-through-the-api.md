# 11: Deactivate and activate through the API

Status: ready-for-agent

Spec: `.scratch/employee-auth/spec.md`

**What to build:** An Administrator deactivates an Employee who left and activates a returning one. Nobody, through the API or the CLI, can leave the shop without an active Administrator.

**Blocked by:** 07 (Deactivate an Employee from the CLI), 08 (Roles and the employee list).

- [ ] `POST /employees/:id/deactivate` (Administrator only) deactivates the Employee, revokes all their sessions and returns `204`.
- [ ] Own id → `409 {"error":"Cannot deactivate self"}`.
- [ ] `POST /employees/:id/activate` (Administrator only) activates a Deactivated Employee and returns `204`. The password and its temporary state do not change.
- [ ] Unknown id → `404 {"error":"Not Found"}`. Storekeeper → `403`.
- [ ] CLI `employee:deactivate` refuses, with an error message, to deactivate the last active Administrator. Through the API this state cannot be reached, because an Administrator cannot deactivate self or change own Role.
- [ ] Tests through HTTP cover the cases above; a test calls the Employee module function used by the CLI for the last-Administrator rule.
- [ ] README describes both endpoints and the last-Administrator rule.
- [ ] Check by hand: deactivate an Employee, `curl` their login → `401`; activate, login → `200`.
