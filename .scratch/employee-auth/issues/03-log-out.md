# 03: Log out

Status: ready-for-agent

Spec: `.scratch/employee-auth/spec.md`

**What to build:** An Employee logs out, and the session ends: its refresh token no longer works. The access token keeps working until it expires (at most 15 minutes), as ADR 0001 accepts.

**Blocked by:** 02 (Log in with a refresh token).

- [ ] `POST /auth/logout` with a valid access token revokes the session named by `sid` and returns `204`. No body is needed.
- [ ] After logout, login with the refresh token of that session → `401 {"error":"Invalid refresh token"}`.
- [ ] Other sessions of the same Employee keep working.
- [ ] Without a token → `401 {"error":"Unauthorized"}`.
- [ ] Tests through HTTP cover the cases above.
- [ ] README describes `POST /auth/logout` and the 15-minute gap.
- [ ] Check by hand: `curl` logout, then `curl` login with the refresh token → `401`.
