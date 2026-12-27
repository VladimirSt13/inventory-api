# 07: Deactivate an Employee from the CLI

Status: ready-for-agent

Spec: `.scratch/employee-auth/spec.md`

**What to build:** The server operator deactivates an Employee who left. The Deactivated Employee cannot log in, and their sessions end. The record stays.

**Blocked by:** 02 (Log in with a refresh token).

- [ ] CLI `employee:deactivate <username>` marks the Employee as deactivated and revokes all their sessions.
- [ ] Login with a password for a Deactivated Employee → `401 {"error":"Invalid credentials"}`, the same answer as a wrong password.
- [ ] Login with a refresh token of a Deactivated Employee → `401 {"error":"Invalid refresh token"}`.
- [ ] Unknown username → the CLI exits with an error message.
- [ ] Tests: call the Employee module function used by the CLI, then check the behaviour through HTTP.
- [ ] README describes the CLI command.
- [ ] Check by hand: deactivate with the CLI, `curl` login → `401`.
