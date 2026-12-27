# 02: Log in with a refresh token

Status: ready-for-agent

Spec: `.scratch/employee-auth/spec.md`

**What to build:** When the access token expires, the Employee logs in with the refresh token instead of the password and gets a new token pair in the same session. A stolen refresh token that is used again ends the whole session.

**Blocked by:** 01 (Sign in with a password).

- [ ] `POST /auth/login` with `{refreshToken}` returns `200` with the same fields as login with a password, and a new refresh token. The presented refresh token becomes used.
- [ ] Presenting any refresh token that was already used, however many rotations ago, revokes the session; the call returns `401 {"error":"Invalid refresh token"}`, and the current refresh token of that session stops working too.
- [ ] Unknown refresh token, revoked session, expired session → `401 {"error":"Invalid refresh token"}`.
- [ ] Each refresh moves the session expiry to 7 days later, but never later than 30 days after the login with a password.
- [ ] The new access token carries the current Role and "password change required" flag from the database.
- [ ] The rate limit of ticket 04 does not apply to login with a refresh token.
- [ ] Tests through HTTP cover rotation, reuse two rotations back, the 7-day window and the 30-day cap with fake `Date`. Before writing them, check in the `jose` docs where expiry checks read the current time.
- [ ] README describes login with a refresh token.
- [ ] Check by hand: `curl` login with a refresh token twice with the same token; the second call and then the newest token both give `401`.
