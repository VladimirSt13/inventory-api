# 09: Add an Employee through the API

Status: ready-for-agent

Spec: `.scratch/employee-auth/spec.md`

**What to build:** An Administrator adds a new Employee with a username, a temporary password and a Role. The new Employee must change the password after the first login.

**Blocked by:** 06 (Temporary password), 08 (Roles and the employee list).

- [ ] `POST /employees` (Administrator only) with `{username, password, role}` → `201 {id, username, role, active}`. The password is temporary.
- [ ] Invalid username, password shorter than 8 characters, unknown Role or bad body → `400 {"error":"Bad Request"}`.
- [ ] Username already taken in any letter case → `409 {"error":"Username taken"}`.
- [ ] Storekeeper → `403 {"error":"Forbidden"}`.
- [ ] Tests through HTTP cover the cases above and the first login of the new Employee.
- [ ] README describes `POST /employees`.
- [ ] Check by hand: as Administrator `curl` `POST /employees`; log in as the new Employee → `passwordChangeRequired: true`.
