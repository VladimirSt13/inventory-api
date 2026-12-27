# 08: Roles and the employee list

Status: ready-for-agent

Spec: `.scratch/employee-auth/spec.md`

**What to build:** Every Employee is an Administrator or a Storekeeper. Routes are open only to Administrators unless a route is explicitly opened to Storekeepers. An Administrator sees the list of all Employees.

**Blocked by:** 01 (Sign in with a password).

- [ ] CLI `employee:create <username> --role administrator|storekeeper` creates an Employee with the given Role. Without `--role` or with an unknown value, the CLI exits with an error message.
- [ ] After authentication, every route requires the Role Administrator by default. A route opens itself to Storekeepers with an explicit marker. A Storekeeper on an Administrator-only route → `403 {"error":"Forbidden"}`.
- [ ] `GET /auth/me`, `POST /auth/logout` and `POST /auth/change-password` are opened to Storekeepers.
- [ ] Unknown route for a signed-in Storekeeper → `404 {"error":"Not Found"}`, not `403`.
- [ ] The "password change required" check runs before the Role check.
- [ ] `GET /employees` (Administrator only) returns `200 [{id, username, role, active}]` for all Employees, Deactivated Employees included.
- [ ] Tests through HTTP cover both Roles on `GET /employees`, on the auth routes and on an unknown route.
- [ ] README describes the Roles, the default rule for new routes and `GET /employees`.
- [ ] Check by hand: create a Storekeeper with the CLI; as Storekeeper `curl` `GET /employees` → `403`, `GET /auth/me` → `200`; as Administrator `GET /employees` → `200`.
