# 06: Temporary password

Status: ready-for-agent

Spec: `.scratch/employee-auth/spec.md`

**What to build:** The server operator resets a forgotten password from the command line. The new password is temporary: the Employee can only change it, see their account and log out until they change it. All sessions of the Employee end.

**Blocked by:** 05 (Change own password).

- [ ] CLI `employee:reset-password <username>` asks for the new password with a hidden prompt, makes it temporary and revokes all sessions of the Employee.
- [ ] Login with a temporary password returns `passwordChangeRequired: true`, and the access token carries the flag.
- [ ] With the flag, only `POST /auth/change-password`, `POST /auth/logout` and `GET /auth/me` work. Any other existing route → `403 {"error":"Password change required"}`. Unknown routes still give `404`.
- [ ] After `POST /auth/change-password`, the returned tokens no longer carry the flag and other routes work.
- [ ] Tests: call the Employee module function used by the CLI, then check the behaviour through HTTP.
- [ ] README describes the CLI command and the temporary-password rule.
- [ ] Check by hand: reset with the CLI, `curl` login → `passwordChangeRequired: true`; `curl` me → `200`; change the password; log in again → `passwordChangeRequired: false`.
