# 05: Change own password

Status: ready-for-agent

Spec: `.scratch/employee-auth/spec.md`

**What to build:** An Employee changes their own password with the current password. Their other sessions end; the current session continues with a new token pair.

**Blocked by:** 02 (Log in with a refresh token).

- [ ] `POST /auth/change-password` with `{currentPassword, newPassword}` returns `200` with a new token pair in the current session, in the same shape as login.
- [ ] All other sessions of the Employee are revoked: their refresh tokens give `401 {"error":"Invalid refresh token"}`.
- [ ] Wrong current password → `400 {"error":"Invalid current password"}`. Bad body or a new password shorter than 8 characters → `400 {"error":"Bad Request"}`.
- [ ] After the change, login with the old password → `401`, with the new password → `200`.
- [ ] The change clears the "password change required" flag (used by ticket 06).
- [ ] Tests through HTTP cover the cases above.
- [ ] README describes `POST /auth/change-password`.
- [ ] Check by hand: log in twice, change the password in one session, `curl` login with the refresh token of the other session → `401`.
