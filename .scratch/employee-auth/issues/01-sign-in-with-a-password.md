# 01: Sign in with a password

Status: ready-for-agent

Spec: `.scratch/employee-auth/spec.md`

**What to build:** The server operator creates an Employee from the command line. The Employee logs in with a username and password, gets an access token and a refresh token, and sees their own account. Every route except `GET /health` and `POST /auth/login` requires a valid access token.

**Blocked by:** None (can start immediately).

- [ ] CLI `employee:create <username>` asks for the password with a hidden prompt and creates an Employee with a permanent password and the Role `administrator`.
- [ ] Username: 3 to 32 characters of Latin letters, digits, `.`, `_`, `-`; stored lowercased; unique in any letter case. Password: at least 8 characters. The CLI refuses invalid input with a clear message.
- [ ] Passwords are hashed with `scrypt` from `node:crypto` with a random salt per password.
- [ ] `POST /auth/login` with `{username, password}` starts a session and returns `200 {accessToken, accessTokenExpiresAt, refreshToken, refreshTokenExpiresAt, passwordChangeRequired}`.
- [ ] Access token: JWT, HS256, 15 minutes, signed with `jose`; claims `sub`, Role, `sid`, "password change required" flag, `exp`. Refresh token: 32 random bytes; the database stores only its hash, in the refresh tokens table. Session expiry is set as in the spec (7 days, capped at 30 days).
- [ ] Wrong username, wrong password → `401 {"error":"Invalid credentials"}`. An unknown username still runs one `scrypt` verification against a dummy hash.
- [ ] A body with both login shapes, neither shape, or wrong field types → `400 {"error":"Bad Request"}`.
- [ ] `GET /auth/me` returns `200 {id, username, role}`.
- [ ] Missing, invalid or expired access token on any route except `GET /health` and `POST /auth/login`, including unknown routes → `401 {"error":"Unauthorized"}`. Unknown route with a valid token → `404 {"error":"Not Found"}`.
- [ ] The server refuses to start when `JWT_SECRET` is missing or shorter than 32 characters. The app factory takes the secret as config. `JWT_SECRET` is in the example environment file.
- [ ] Tests through HTTP cover login, me, `401` cases, the `400` cases, token expiry after 15 minutes, and `GET /health` without a token. The existing not-found test is changed into an anonymous case (`401`) and a signed-in case (`404`). A test calls the Employee module function used by the CLI and then logs in through HTTP.
- [ ] README describes `JWT_SECRET`, the CLI command, `POST /auth/login` with a password, `GET /auth/me` and the `401` rule.
- [ ] Check by hand: create an Employee with the CLI, `curl` login, `curl` me with and without the token.
