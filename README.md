# inventory-api

Inventory API for a small shop. Employees sign in with a username and password; every route except `GET /health` and `POST /auth/login` needs an access token.

## Stack

- Node.js 24 or newer, npm
- TypeScript (ESM)
- Express 5
- Drizzle ORM with SQLite in a file (`better-sqlite3`)
- Vitest and supertest

## Getting started

1. Install the dependencies: `npm ci --ignore-scripts`. Without `--ignore-scripts`, npm tries to compile `better-sqlite3` and fails if there is no C++ compiler. The package already contains ready binaries.
2. Copy `.env.example` to `.env` and set `JWT_SECRET` (see [Configuration](#configuration)).
3. Apply the database migrations: `npm run db:migrate`
4. Create the first Administrator: `npm run employee:create -- <username> --role administrator`
5. Start the development server: `npm run dev`
6. Check the server: `curl http://localhost:3000/health`

## Configuration

The server reads these environment variables. If a `.env` file exists, it loads them from that file.

| Variable     | Default               | Meaning                                                  |
| ------------ | --------------------- | -------------------------------------------------------- |
| `PORT`       | `3000`                | HTTP port                                                |
| `DB_FILE`    | `./data/inventory.db` | Path to the SQLite database                              |
| `JWT_SECRET` | none, required        | Secret that signs access tokens; at least 32 characters  |

The server refuses to start when `JWT_SECRET` is missing or shorter than 32 characters. To make a secret:

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

## Scripts

| Script                | What it does                                       |
| --------------------- | -------------------------------------------------- |
| `npm run dev`         | Starts the server with reload on file changes      |
| `npm run build`       | Compiles TypeScript from `src/` to `dist/`         |
| `npm start`           | Starts the compiled server from `dist/`            |
| `npm run typecheck`   | Checks the types without emitting files            |
| `npm test`            | Runs the tests once                                |
| `npm run db:generate` | Generates SQL migrations from `src/db/schema.ts`   |
| `npm run db:migrate`  | Applies the migrations in `drizzle/` to `DB_FILE`  |
| `npm run employee:create -- <username> --role <role>` | Creates an Employee (see below) |
| `npm run employee:deactivate -- <username>` | Deactivates an Employee (see below) |
| `npm run employee:reset-password -- <username>` | Resets a password to a temporary one (see below) |

The server does not apply migrations at startup. Run `npm run db:migrate` yourself.

### Create an Employee

```sh
npm run employee:create -- alice --role administrator
```

The command asks for the password twice with a hidden prompt, so the password does not stay in the shell history. It creates an Employee with a permanent password and the given Role. It uses `DB_FILE` from the environment or `.env`.

- Username: 3 to 32 characters: Latin letters, digits, `.`, `_`, `-`. It is stored in lowercase and must be unique in any letter case.
- Password: at least 8 characters.
- `--role`: required; `administrator` or `storekeeper` (see [Roles](#roles)).

The command refuses invalid input with a message and exits with code 1.

If the username starts with `-`, put a second `--` before it, so that it is not read as an option. In `employee:create` the username then comes last:

```sh
npm run employee:create -- --role storekeeper -- -bob
npm run employee:deactivate -- -- -bob
npm run employee:reset-password -- -- -bob
```

### Deactivate an Employee

```sh
npm run employee:deactivate -- alice
```

Use it for an Employee who left. The command marks the Employee as deactivated and ends all their sessions. It uses `DB_FILE` from the environment or `.env`. The server can keep running.

- The Deactivated Employee cannot log in, either with the password or with a refresh token.
- Access tokens that were already issued stay valid until they expire (at most 15 minutes), but not on routes for Administrators.
- The record stays, so the username stays taken.
- The username works in any letter case. For an unknown username, the command prints an error message and exits with code 1.
- The command refuses to deactivate the last active Administrator with an error message and exits with code 1, so that the shop always has an Employee who can manage the others.
- To activate the Employee again, use [`POST /employees/:id/activate`](#post-employeesidactivate).

### Reset a password

```sh
npm run employee:reset-password -- alice
```

Use it for an Employee who forgot the password. The command asks for the new password twice with a hidden prompt. The new password is temporary (see [Temporary password](#temporary-password)), and all sessions of the Employee end. It uses `DB_FILE` from the environment or `.env`. The server can keep running.

- Password: at least 8 characters.
- Access tokens that were already issued stay valid until they expire (at most 15 minutes), but not on routes for Administrators.
- A Deactivated Employee stays deactivated.
- If login was blocked with `429` after failed logins, the Employee can log in with the new password at once.
- The username works in any letter case. For an unknown username or invalid input, the command prints an error message and exits with code 1.

## API

### `GET /health`

Checks that the server runs and the database answers.

- `200 {"status":"ok"}`: the server and the database work.
- `503 {"status":"error"}`: the database does not answer.

### Authentication rule

Only `GET /health` and `POST /auth/login` work without authentication. Every other route needs an access token in the header `Authorization: Bearer <accessToken>`, including routes that do not exist.

- No, invalid or expired access token: `401 {"error":"Unauthorized"}`.
- Unknown route, or a path that cannot be decoded, with a valid access token: `404 {"error":"Not Found"}`.
- A request that cannot be read, for example a body that is not valid JSON or is over 100 kB: `400 {"error":"Bad Request"}`.
- Unexpected errors: `500 {"error":"Internal Server Error"}`.

### Roles

Every Employee has exactly one Role:

- `administrator`: manages other Employees and can use every route.
- `storekeeper`: works with the goods and can use only the routes that are opened to Storekeepers: `GET /auth/me`, `POST /auth/logout` and `POST /auth/change-password`.

A Storekeeper on a route for Administrators gets `403 {"error":"Forbidden"}`. An unknown route gives `404` for both Roles. The Role is part of the access token, so a new Administrator can use the routes for Administrators after the next login or refresh.

On routes for Administrators the server also checks in the database that the Employee is active and still an Administrator. An Administrator who was deactivated or demoted gets `403 {"error":"Forbidden"}` there at once, also with an access token that has not expired. Without this check they could activate themselves or add a new Administrator with it. The server also checks that the session has not ended: after logout, a password reset or a change of password in another session, the old access token gives `401 {"error":"Unauthorized"}` on these routes.

**New routes are for Administrators only by default.** Add the router to `protectedRoutes` in `src/app.ts`. To open a route to Storekeepers, put the marker `openToStorekeepers` before its handler:

```ts
import { openToStorekeepers } from "../auth/authorization.js";

router.get("/items", openToStorekeepers, handler); // both Roles
router.post("/items", handler); // Administrators only
```

A route that reads a body needs `express.json()` after the markers and before its handler. The body is then parsed only after the checks, so a bad body does not hide a `403` or `404`.

The rule covers routes (`router.get`, `router.post`, ...). Do not answer requests from `router.use` handlers: they are not checked.

### Temporary password

A password that an Administrator set for a new Employee with [`POST /employees`](#post-employees), or that was reset, is temporary: the person who set it knows it. The Employee must change it with [`POST /auth/change-password`](#post-authchange-password).

- Login with a temporary password works and returns `"passwordChangeRequired": true`.
- Until the change, only `POST /auth/change-password`, `POST /auth/logout` and `GET /auth/me` work. Any other existing route gives `403 {"error":"Password change required"}`, for both Roles. An unknown route gives `404`.
- The new password must differ from the temporary one.
- The change returns new tokens that work for the other routes. The state is part of the access token, so an old access token stays limited.

New routes are closed for a temporary password by default. The marker `openWithTemporaryPassword` in `src/auth/authorization.ts` opens a route; use it together with `openToStorekeepers` if the route is for both Roles.

### `POST /auth/login` with a password

Starts a session. Body: `{"username": "...", "password": "..."}`. The username works in any letter case.

```sh
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"alice","password":"<password>"}'
```

- `200 {accessToken, accessTokenExpiresAt, refreshToken, refreshTokenExpiresAt, passwordChangeRequired}`. The access token is valid for 15 minutes. The refresh token is valid for 7 days. The times are ISO 8601 strings in UTC.
- `401 {"error":"Invalid credentials"}`: wrong username, wrong password or a Deactivated Employee. The answer is the same for all three.
- `429 {"error":"Too Many Requests"}`: 5 logins with a password failed for this username in the last 15 minutes. Until fewer than 5 failures are left in that window, login with a password is blocked for the username, even with the right password. Attempts during the block do not make it longer.
  - The limit counts per username in any letter case, and also for usernames that do not exist. A successful login with a password clears the count, and a new password (a reset or a change) starts a new one.
  - Login with a refresh token is not limited, and existing sessions keep working.
  - The count is kept in memory, so it resets when the server restarts.
- `400 {"error":"Bad Request"}`: the body is not JSON, has fields other than `username` and `password`, or a field is not a string.

### `POST /auth/login` with a refresh token

Continues a session when the access token has expired, without the password. Body: `{"refreshToken": "..."}`.

```sh
curl -X POST http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"refreshToken":"<refreshToken>"}'
```

- `200` with the same fields as login with a password. The response has a new refresh token. The presented refresh token is now used and does not work again. The new access token carries the current Role and "password change required" flag of the Employee.
- Each refresh moves the session expiry (`refreshTokenExpiresAt`) to 7 days later, but never later than 30 days after the login with a password. After that, sign in with the password again.
- `401 {"error":"Invalid refresh token"}`: the token is unknown, the session has expired, the session was revoked, or the Employee is deactivated.
- A refresh token that was already used, however many rotations ago, revokes the whole session: the call gives `401 {"error":"Invalid refresh token"}`, and the newest refresh token of that session stops working too. Access tokens that were already issued stay valid until they expire (at most 15 minutes). If two refreshes with the same token arrive at the same time, the second one counts as reuse.

### `GET /auth/me`

Returns the id, username and Role of the signed-in Employee.

```sh
curl http://localhost:3000/auth/me -H "Authorization: Bearer <accessToken>"
```

- `200 {"id": 1, "username": "alice", "role": "administrator"}`
- `401 {"error":"Unauthorized"}`: no, invalid or expired access token.

### `POST /auth/logout`

Ends the session of the access token. No body is needed.

```sh
curl -X POST http://localhost:3000/auth/logout -H "Authorization: Bearer <accessToken>"
```

- `204` without a body. The refresh token of this session no longer works: login with it gives `401 {"error":"Invalid refresh token"}`. Other sessions of the same Employee keep working. A repeated logout also gives `204`.
- `401 {"error":"Unauthorized"}`: no, invalid or expired access token.

Logout does not end access tokens that were already issued. They keep working until they expire, for at most 15 minutes, but not on routes for Administrators. The client must delete its access token at logout.

### `POST /auth/change-password`

Changes the password of the signed-in Employee. Body: `{"currentPassword": "...", "newPassword": "..."}`.

```sh
curl -X POST http://localhost:3000/auth/change-password \
  -H "Authorization: Bearer <accessToken>" \
  -H "Content-Type: application/json" \
  -d '{"currentPassword":"<password>","newPassword":"<new password>"}'
```

- `200` with the same fields as login. The current session continues with this new token pair, and its expiry moves as in a login with a refresh token. All other sessions of the Employee end: their refresh tokens give `401 {"error":"Invalid refresh token"}`.
- `400 {"error":"Invalid current password"}`: the current password is wrong. The password does not change.
- `400 {"error":"Bad Request"}`: the body is not JSON, has fields other than `currentPassword` and `newPassword`, a field is not a string, or the new password has fewer than 8 characters. Also if the current password is [temporary](#temporary-password) and the new password is the same.
- `401 {"error":"Unauthorized"}`: no, invalid or expired access token, or the session has already ended (for example after logout). The password does not change.
- `429 {"error":"Too Many Requests"}`: 5 wrong current passwords for this Employee in the last 15 minutes, in all sessions together. Until fewer than 5 are left in that window, the password cannot be changed here, even with the right current password. A successful change clears the count. The count is separate from the limit of login, so login keeps working. It is kept in memory and resets when the server restarts.

The client must replace both stored tokens. The previous refresh token of the current session counts as used: if it is presented again, the whole session is revoked. Access tokens that were already issued, also in the other sessions, stay valid until they expire (at most 15 minutes).

### `GET /employees`

Administrator only. Returns all Employees, Deactivated Employees included (`"active": false`).

```sh
curl http://localhost:3000/employees -H "Authorization: Bearer <accessToken>"
```

- `200 [{"id": 1, "username": "alice", "role": "administrator", "active": true}]`
- `401 {"error":"Unauthorized"}`: no, invalid or expired access token.
- `403 {"error":"Forbidden"}`: the signed-in Employee is a Storekeeper.

### `POST /employees`

Administrator only. Adds an Employee with a [temporary password](#temporary-password). The new Employee must change it after the first login.

```sh
curl -X POST http://localhost:3000/employees \
  -H "Authorization: Bearer <accessToken>" \
  -H "Content-Type: application/json" \
  -d '{"username":"bob","password":"<temporary password>","role":"storekeeper"}'
```

- `201 {"id": 2, "username": "bob", "role": "storekeeper", "active": true}`. The username is stored in lowercase.
- `400 {"error":"Bad Request"}`: the body is not JSON or not exactly `{username, password, role}` with strings, the username is not 3 to 32 characters of Latin letters, digits, `.`, `_` or `-`, the password has fewer than 8 characters, or the Role is not `administrator` or `storekeeper`.
- `401 {"error":"Unauthorized"}`: no, invalid or expired access token.
- `403 {"error":"Forbidden"}`: the signed-in Employee is a Storekeeper.
- `409 {"error":"Username taken"}`: an Employee, active or deactivated, already has this username in any letter case. To let a Deactivated Employee return, use [`POST /employees/:id/activate`](#post-employeesidactivate).

### `PATCH /employees/:id`

Administrator only. Changes the Role of another Employee.

```sh
curl -X PATCH http://localhost:3000/employees/2 \
  -H "Authorization: Bearer <accessToken>" \
  -H "Content-Type: application/json" \
  -d '{"role":"administrator"}'
```

- `200 {"id": 2, "username": "bob", "role": "administrator", "active": true}`
- `400 {"error":"Bad Request"}`: the body is not exactly `{role}` with `administrator` or `storekeeper`.
- `401 {"error":"Unauthorized"}`: no, invalid or expired access token.
- `403 {"error":"Forbidden"}`: the signed-in Employee is a Storekeeper.
- `404 {"error":"Not Found"}`: there is no Employee with this id.
- `409 {"error":"Cannot change own role"}`: the id is your own.
- `409 {"error":"Cannot remove last Administrator"}`: no active Administrator would remain. This can happen only if you are deactivated from the command line at the same moment.

A demoted Administrator loses the routes for Administrators at once. A promoted Storekeeper gets them when the access token is renewed (login with the refresh token or with the password), after at most 15 minutes. The sessions of the Employee do not end.

### `POST /employees/:id/deactivate`

Administrator only. Deactivates an Employee who left and ends all their sessions. The record stays. No body is needed.

```sh
curl -X POST http://localhost:3000/employees/2/deactivate -H "Authorization: Bearer <accessToken>"
```

- `204` without a body. The Employee cannot log in, either with the password or with a refresh token. Access tokens that were already issued stay valid until they expire (at most 15 minutes), but not on routes for Administrators. A repeated call also gives `204`.
- `404 {"error":"Not Found"}`: no Employee has this id.
- `409 {"error":"Cannot deactivate self"}`: the id is your own.
- `409 {"error":"Cannot remove last Administrator"}`: the Employee is the last active Administrator. This can happen only if you are deactivated from the command line at the same moment.
- `401 {"error":"Unauthorized"}`: no, invalid or expired access token.
- `403 {"error":"Forbidden"}`: the signed-in Employee is a Storekeeper.

### `POST /employees/:id/activate`

Administrator only. Activates a Deactivated Employee who returns. No body is needed.

```sh
curl -X POST http://localhost:3000/employees/2/activate -H "Authorization: Bearer <accessToken>"
```

- `204` without a body. The Employee can log in again. The password does not change; a temporary password stays temporary. Sessions from before the deactivation stay ended. For an active Employee the call changes nothing and also gives `204`.
- `404 {"error":"Not Found"}`: no Employee has this id.
- `401 {"error":"Unauthorized"}`: no, invalid or expired access token.
- `403 {"error":"Forbidden"}`: the signed-in Employee is a Storekeeper.

### `POST /employees/:id/reset-password`

Administrator only. Sets a [temporary password](#temporary-password) for an Employee who forgot the password and ends all their sessions. Body: `{"password": "..."}`.

```sh
curl -X POST http://localhost:3000/employees/2/reset-password \
  -H "Authorization: Bearer <accessToken>" \
  -H "Content-Type: application/json" \
  -d '{"password":"<temporary password>"}'
```

- `204` without a body. The old password and the refresh tokens of the Employee no longer work. Login with the new password returns `"passwordChangeRequired": true`. Access tokens that were already issued stay valid until they expire (at most 15 minutes), but not on routes for Administrators.
- `400 {"error":"Bad Request"}`: the body is not exactly `{password}` with a string, or the password has fewer than 8 characters.
- `401 {"error":"Unauthorized"}`: no, invalid or expired access token.
- `403 {"error":"Forbidden"}`: the signed-in Employee is a Storekeeper.
- `404 {"error":"Not Found"}`: no Employee has this id.

A Deactivated Employee stays deactivated. The new password works after [activation](#post-employeesidactivate).

If login or a change of password was blocked with `429`, the Employee can use the new password at once.

You can reset your own password. Your sessions end too, the current one included: your refresh token stops working, and your access token no longer works on routes for Administrators. Log in with the new password and change it. To change your own password without this, use [`POST /auth/change-password`](#post-authchange-password).

## Project structure

```
src/
  app.ts                  Express app; receives the database and the config (JWT secret)
  server.ts               Reads the config, starts the server, shuts it down on SIGINT/SIGTERM
  config.ts               Checks JWT_SECRET
  db/client.ts            Creates the database connection
  db/schema.ts            Drizzle table definitions: employees, sessions, refresh tokens
  employees/              Employee module: username and password rules, password hashing
  sessions/session.ts     Session module: sessions, access and refresh tokens
  auth/middleware.ts      Rejects requests without a valid access token
  auth/password-attempt-limiter.ts  Counts wrong passwords, at login and at a change of password
  auth/authorization.ts   Checks the Role and the temporary password on every route; markers
  routes/request-body.ts  Checks the fields of a request body
  routes/health.ts        GET /health
  routes/auth.ts          POST /auth/login, GET /auth/me, POST /auth/logout, POST /auth/change-password
  routes/employees.ts     GET and POST /employees, PATCH /employees/:id, POST /employees/:id/deactivate, /activate and /reset-password
  cli/employee-create.ts  CLI command employee:create
  cli/employee-deactivate.ts  CLI command employee:deactivate
  cli/employee-reset-password.ts  CLI command employee:reset-password
  cli/shared.ts           Username argument, hidden password prompt and error messages for the CLI commands
tests/              Tests; they use an in-memory database, or a temporary file to test locks
drizzle/            Generated migrations
docs/agents/        Configuration for the agent skills
```
