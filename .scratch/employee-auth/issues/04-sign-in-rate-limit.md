# 04: Sign-in rate limit

Status: ready-for-agent

Spec: `.scratch/employee-auth/spec.md`

**What to build:** Nobody can guess a password by trying many times: after 5 failed logins with a password for one username in 15 minutes, login for that username is blocked until the window passes.

**Blocked by:** 01 (Sign in with a password).

- [ ] The counter is kept in memory per lowercased username and is created inside the app factory, so each app instance has its own counter.
- [ ] After 5 failed logins with a password in 15 minutes, login with a password for that username → `429 {"error":"Too Many Requests"}`, even with the right password.
- [ ] Failed attempts for unknown usernames count too.
- [ ] A successful login with a password clears the counter for that username.
- [ ] Login with a refresh token is not limited.
- [ ] Tests through HTTP cover the limit, the end of the 15-minute window with fake `Date`, the reset after success, and case-insensitive usernames.
- [ ] README describes the limit and that it resets on server restart.
- [ ] Check by hand: 6 `curl` logins with a wrong password → the sixth gives `429`.
