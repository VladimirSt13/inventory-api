# 10: Change a Role through the API

Status: ready-for-agent

Spec: `.scratch/employee-auth/spec.md`

**What to build:** An Administrator promotes a Storekeeper or demotes another Administrator. An Administrator cannot change their own Role, so at least one active Administrator always remains. The change takes effect when the other Employee's access token is renewed.

**Blocked by:** 08 (Roles and the employee list).

- [ ] `PATCH /employees/:id` (Administrator only) with `{role}` → `200 {id, username, role, active}`.
- [ ] Own id → `409 {"error":"Cannot change own role"}`.
- [ ] Unknown id → `404 {"error":"Not Found"}`. Unknown Role or bad body → `400 {"error":"Bad Request"}`. Storekeeper → `403`.
- [ ] After the change, the next login with a refresh token of that Employee returns an access token with the new Role.
- [ ] Tests through HTTP cover the cases above.
- [ ] README describes `PATCH /employees/:id` and the delay of up to 15 minutes.
- [ ] Check by hand: demote another Administrator, log in as them with the refresh token, `curl` `GET /employees` → `403`.
