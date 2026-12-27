# 12: Reset a password through the API

Status: ready-for-agent

Spec: `.scratch/employee-auth/spec.md`

**What to build:** An Administrator resets the password of an Employee who forgot it. The new password is temporary, and all sessions of that Employee end.

**Blocked by:** 06 (Temporary password), 08 (Roles and the employee list).

- [ ] `POST /employees/:id/reset-password` (Administrator only) with `{password}` sets a temporary password, revokes all sessions of the Employee and returns `204`.
- [ ] Password shorter than 8 characters or bad body → `400 {"error":"Bad Request"}`. Unknown id → `404 {"error":"Not Found"}`. Storekeeper → `403`.
- [ ] After the reset, the old password gives `401`; login with the new one returns `passwordChangeRequired: true`; the old refresh tokens give `401`.
- [ ] Tests through HTTP cover the cases above.
- [ ] README describes the endpoint.
- [ ] Check by hand: reset with `curl`, log in as that Employee → `passwordChangeRequired: true`.
