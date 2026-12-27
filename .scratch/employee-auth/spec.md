# Spec: Employee authentication and Roles

Status: ready-for-agent

## Problem Statement

The inventory API has no authentication. Anyone who can reach the server could use every endpoint that will be added. The shop needs to know which Employee makes a request, and only Employees of the warehouse may use the API. The owner of the shop must be able to add and remove Employees without shell access to the server, and a Storekeeper must not be able to manage other Employees.

## Solution

Every Employee has an account with a username, a password and one Role: Administrator or Storekeeper. There is no self-registration. The first Administrator is created with a command-line script on the server; after that, an Administrator adds, deactivates, reactivates and resets the password of Employees through the API.

An Employee signs in with a username and password and gets a short-lived access token and a refresh token. The access token goes in the `Authorization: Bearer` header of every request. When it expires, the client signs in again with the refresh token instead of the password and gets a new pair. Logout ends the session.

Without authentication only `GET /health` and login (`POST /auth/login`) are available. There is no registration. Every other endpoint, including every new one, requires a signed-in Employee. A new endpoint is open only to Administrators unless it is explicitly opened to Storekeepers.

## User Stories

### Signing in and sessions

1. As an Employee, I want to sign in with my username and password, so that I can use the API.
2. As an Employee, I want my username to work in any letter case, so that I do not fail to sign in because of a capital letter.
3. As an Employee, I want to get an access token and a refresh token with their expiry times when I sign in, so that my client knows when to refresh.
4. As an Employee, I want to get a new access token by logging in with my refresh token, so that I do not have to type my password every 15 minutes.
5. As an Employee, I want my session to stay alive while I use it at least once in 7 days, so that I do not sign in every shift.
6. As an Employee, I want to sign in again at most every 30 days, so that a forgotten device does not stay signed in forever.
7. As an Employee, I want to log out, so that nobody can continue my session on a shared device.
8. As an Employee, I want to see my own id, username and Role, so that I can check which account my token belongs to.
9. As an Employee, I want a clear `401` when my access token is missing, invalid or expired, so that my client knows it must refresh or sign in.
10. As an Employee, I want a single "Invalid credentials" answer for a wrong username, a wrong password and a Deactivated Employee, so that nobody can find out which usernames exist.
11. As the shop owner, I want sign-in to be blocked for a username after 5 failed attempts in 15 minutes, so that nobody can guess a password.
11a. As an Employee, I want a successful sign-in to clear my failed attempts, so that a few typos over a shift do not lock me out.
11b. As the shop owner, I want sign-in for an unknown username to take as long as for a known one, so that nobody can find out which usernames exist from the response time.
12. As the shop owner, I want a stolen refresh token to end the whole session when it is used again, so that the thief and the Employee are both signed out.
13. As an anonymous caller, I want to get `401` for any route except `GET /health` and login, including unknown routes, so that the API does not show which routes exist.
14. As a monitoring tool, I want `GET /health` to stay public, so that I can check the server without credentials.

### Passwords

15. As an Employee, I want to change my password with my current password, so that I can keep my account safe.
16. As an Employee, I want my other sessions to end when I change my password, so that a person who knows my old password loses access.
17. As an Employee, I want to get a new token pair after I change my password, so that I can continue working without signing in again.
18. As an Employee with a temporary password, I want to be told that I must change it, so that I know why other requests fail.
19. As the shop owner, I want an Employee with a temporary password to be able to do nothing except change the password, see their own account and log out, so that the Administrator never knows a password that is in use.
20. As an Employee, I want the password to have at least 8 characters, so that it is not trivial to guess.

### Managing Employees (Administrator)

21. As an Administrator, I want to see a list of all Employees with their username, Role and whether they are active, so that I know who has access.
22. As an Administrator, I want to add an Employee with a username, a temporary password and a Role, so that a new worker can start.
23. As an Administrator, I want the server to refuse a username that is already taken in any letter case, so that every Employee is unique.
24. As an Administrator, I want the server to refuse a username that is not 3 to 32 characters of Latin letters, digits, `.`, `_` or `-`, so that usernames are easy to type.
25. As an Administrator, I want to change the Role of another Employee, so that I can promote a Storekeeper or demote an Administrator.
26. As an Administrator, I want to deactivate an Employee who left, so that they can no longer sign in, while their record stays.
27. As an Administrator, I want deactivation to end all sessions of that Employee, so that they lose access within 15 minutes.
28. As an Administrator, I want to activate a Deactivated Employee again, so that a returning worker keeps the same record and password; if a new password is needed, I reset it.
29. As an Administrator, I want to reset the password of an Employee to a temporary one, so that an Employee who forgot the password can work again.
30. As an Administrator, I want a password reset to end all sessions of that Employee, so that an attacker with the old password loses access.
31. As an Administrator, I want the server to refuse to change my own Role or deactivate me, so that the shop never loses its last Administrator by mistake.
32. As an Administrator, I want to do everything a Storekeeper can do, so that the owner can also work with goods.

### Storekeeper

33. As a Storekeeper, I want to get `403` for endpoints I may not use, so that I know the request was understood but not allowed.
34. As a Storekeeper, I want to use the endpoints that are opened to Storekeepers, so that I can do my work.

### Server operator (CLI)

35. As the server operator, I want to create the first Administrator with a command-line script, so that the shop can start without any Employee in the database.
36. As the server operator, I want to create an Employee with a given Role from the command line, so that I can recover when no Administrator can sign in.
36a. As the server operator, I want a password that I set when I create an Employee from the command line to be permanent, so that I do not have to change a password that I typed myself.
37. As the server operator, I want to deactivate an Employee from the command line, so that I can remove access in an emergency.
38. As the server operator, I want to reset a password from the command line, so that I can recover an Administrator who forgot the password.
38a. As the server operator, I want a password reset from the command line to end all sessions of that Employee and make the new password temporary, so that it works the same way as a reset by an Administrator.
39. As the server operator, I want the scripts to ask for the password with a hidden prompt, so that the password does not stay in the shell history.
40. As the server operator, I want the scripts to refuse an action that leaves no active Administrator, so that I cannot lock the shop out.
41. As the server operator, I want the server to refuse to start without a `JWT_SECRET` of at least 32 characters, so that tokens are never signed with a weak or missing secret.

### Developer

42. As a developer, I want every new endpoint to require a signed-in Administrator unless I open it explicitly, so that forgetting a declaration fails safe and visibly.
43. As a developer, I want a simple way to open an endpoint to Storekeepers, so that adding inventory endpoints stays easy.

## Implementation Decisions

### Modules

- **Employee module** (deep module): owns Employees and their passwords. Interface, roughly: create Employee, find by username, verify credentials, change Role, deactivate, activate, reset password, change own password, list Employees. It enforces username rules, password length, case-insensitive uniqueness, and the "at least one active Administrator" rule. Both the HTTP routes and the CLI scripts call this module; neither duplicates its rules.
- **Session module** (deep module): owns sessions and tokens. Interface, roughly: start session (returns token pair), refresh (rotates the refresh token), end session, end all sessions of an Employee, verify access token. It hides JWT signing, refresh token hashing, rotation, reuse detection and expiry rules.
- **Authentication middleware**: one global middleware mounted before all routers except `GET /health` and `POST /auth/login`, which are the only public routes. It reads the bearer token, verifies it with the Session module and attaches the Employee id, Role, session id and the "password change required" flag to the request. Missing or bad token → `401`.
- **Authorization**: the default after authentication is "Administrator only". A route opens itself to Storekeepers with an explicit marker (for example a per-route middleware). A route that has no marker is treated as Administrator-only. The "password change required" check runs before the Role check and allows only `/auth/change-password`, `/auth/logout` and `/auth/me`. On an Administrator-only route the server also checks in the database that the Employee is active and still an Administrator; otherwise `403 {"error":"Forbidden"}`. Without this, a deactivated Administrator could use an old access token to activate themselves or to add a new Administrator. The server also checks there that the session has not ended; otherwise `401 {"error":"Unauthorized"}`, so logout and a password reset stop a stolen access token of an Administrator at once. Routes opened to Storekeepers have no such database checks. All these checks apply only to routes that exist: a request to an unknown route from any signed-in Employee, whatever the Role or the password state, gets `404`.
- **Login rate limiter**: applies only to login with a password, not to login with a refresh token. In-memory counter of failed sign-ins per lowercased username; 5 failures in 15 minutes → `429`, even with the right password. A successful sign-in clears the counter for that username. Created inside the app factory so each app instance has its own counter. Resets on server restart; acceptable for a single process.
- **Change-password rate limiter**: the same rule (5 wrong current passwords in 15 minutes → `429`) per Employee for `POST /auth/change-password`, so that a stolen access token cannot be used to guess the password. Its counter is separate from login, so such a token cannot block login either. A successful change clears it.
- **Password reset and the limiters**: a reset through the API clears both counters of the Employee, so that they can use the new password at once. A reset from the command line cannot do this, because the counters are in the memory of the server.
- **Sign-in timing**: when the username does not exist, the Employee module still runs one `scrypt` verification against a fixed dummy hash, so the response time does not show whether the username exists.
- **CLI scripts**: thin wrappers that parse arguments, prompt for a hidden password with `node:readline`, and call the Employee and Session modules. Commands: `employee:create <username> --role administrator|storekeeper`, `employee:deactivate <username>`, `employee:reset-password <username>`. A password set by `employee:create` is permanent. `employee:reset-password` ends all sessions of the Employee and makes the new password temporary, as a reset by an Administrator does. `employee:deactivate` ends all sessions of the Employee.
- **App factory**: the app factory takes a config object with the JWT secret in addition to the database. The server reads `JWT_SECRET` from the environment and refuses to start if it is missing or shorter than 32 characters. `JWT_SECRET` is added to the example environment file and the README.

### Tokens and sessions (see ADR 0001)

- Access token: JWT, HS256, lifetime 15 minutes. Claims: Employee id (`sub`), Role, session id (`sid`), "password change required" flag, `exp`. Library: `jose` (new dependency; check the current version and its docs before use).
- Refresh token: 32 random bytes, sent to the client once; the database stores only its SHA-256 hash.
- One sign-in creates one session. The session expires 7 days after the last refresh, and never later than 30 days after sign-in.
- Refresh rotates the refresh token: the old one becomes invalid. If any refresh token that was already used is presented again, however many rotations ago, the whole session is revoked. Two concurrent refreshes with the same token count as reuse.
- Logout revokes the session named by `sid`. Deactivation, password reset by an Administrator and change of own password revoke sessions as described in the user stories. Already issued access tokens stay valid until they expire (at most 15 minutes), except on Administrator-only routes; this gap is accepted.
- A change of Role takes effect at the next refresh, because the Role is a claim in the access token. The loss of the Role Administrator takes effect at once on Administrator-only routes (see Authorization).
- Password hashing: `scrypt` from `node:crypto` with a random salt per password; compare in constant time.

### Schema changes

- New table for Employees: id, username (stored lowercased, unique), password hash, Role (`administrator` or `storekeeper`), active flag, "password change required" flag, created-at time.
- New table for sessions: id, Employee id, created-at time, expires-at time (sliding, capped at 30 days after creation), revoked-at time.
- New table for refresh tokens: id, session id, token hash (unique), issued-at time, used-at time. Every issued refresh token gets a row. A refresh marks the presented token as used and adds a row for the new one. A presented token whose row is already marked as used revokes the session. Rows stay until their session is cleaned up, which is out of scope.
- Expired session rows stay in the table; cleanup is out of scope.

### API contract

Errors keep the existing `{"error": "..."}` shape.

Public (the only two routes without authentication; there is no registration):

- `GET /health`, unchanged.
- `POST /auth/login`, one endpoint for two ways to log in, like the token endpoint of OAuth 2.0. The body has exactly one of two shapes:
  - With a password: `{username, password}` → `200 {accessToken, accessTokenExpiresAt, refreshToken, refreshTokenExpiresAt, passwordChangeRequired}`; `401 {"error":"Invalid credentials"}`; `429 {"error":"Too Many Requests"}`. Starts a new session.
  - With a refresh token: `{refreshToken}` → `200` with the same fields; `401 {"error":"Invalid refresh token"}`. Continues the existing session and rotates the refresh token.
  - A body with both shapes, neither shape, or wrong field types → `400 {"error":"Bad Request"}`.

Any signed-in Employee:

- `POST /auth/logout` → `204`.
- `GET /auth/me` → `200 {id, username, role}`.
- `POST /auth/change-password` body `{currentPassword, newPassword}` → `200` with a new token pair; `400 {"error":"Bad Request"}` for a bad body; `400 {"error":"Invalid current password"}` for a wrong current password; `429 {"error":"Too Many Requests"}` after 5 wrong current passwords in 15 minutes. A `401` is not used here, because a client treats `401` as an expired access token.

Administrator only:

- `GET /employees` → `200 [{id, username, role, active}]`.
- `POST /employees` body `{username, password, role}` → `201 {id, username, role, active}`; `400`; `409 {"error":"Username taken"}`.
- `PATCH /employees/:id` body `{role}` → `200`; `400`; `404`; `409 {"error":"Cannot change own role"}`; `409 {"error":"Cannot remove last Administrator"}`.
- `POST /employees/:id/deactivate` → `204`; `404`; `409 {"error":"Cannot deactivate self"}`; `409 {"error":"Cannot remove last Administrator"}`.
- `POST /employees/:id/activate` → `204`; `404`. The password and its temporary state do not change.
- `POST /employees/:id/reset-password` body `{password}` → `204`; `400`; `404`.

Common responses for protected routes:

- No, invalid or expired access token → `401 {"error":"Unauthorized"}`. This includes unknown routes for anonymous callers.
- Temporary password not yet changed → `403 {"error":"Password change required"}`.
- Role not allowed → `403 {"error":"Forbidden"}`.
- Unknown route for a signed-in Employee → `404 {"error":"Not Found"}`, for both Roles and also with a temporary password.

### Ticket split

The work is split into twelve tickets in the `issues` folder next to this spec, each verifiable with an API request. Tickets 01–07 cover authentication; the Role is stored but not checked, and every Employee created there gets the Role `administrator`. Tickets 08–12 add Roles and the management of Employees through the API.

## Testing Decisions

- Good tests check external behaviour only: HTTP status codes and bodies, and whether a token or a credential works afterwards. They do not inspect table rows, hash formats or JWT internals.
- **Seam 1 — HTTP through the app factory.** Most tests call the API with supertest on an in-memory database, as the existing health and not-found tests do. Time-based rules (15 minutes, 7 days, 30 days, the 15-minute rate-limit window) use Vitest fake timers that fake only `Date`, so supertest timers keep working. No clock parameter is added.
- **Seam 2 — Employee module as called by the CLI.** Tests call the module functions that the CLI uses (for example create Employee) and check the result through Seam 1 (the new Employee can sign in). The CLI wrapper with the hidden prompt is not tested automatically; check it by hand.
- Before writing the time-based tests, check in the `jose` docs that token expiry checks read the current time from `Date`. If they do not, pass the current time to the verification explicitly from `Date`, so that the fake timers still control it.
- Prior art: the existing health and not-found tests.
- The existing not-found test sends a request without a token. Under the new rule that returns `401`, so the test must change: one case for an anonymous caller (`401`) and one for a signed-in Employee (`404`).
- `GET /health` gets a test that it stays reachable without a token.

## Out of Scope

- Self-registration in any form.
- Cookies and browser clients (SPA); CSRF protection.
- Password reset by email; Employees have no email in the system.
- Cleanup of expired session rows.
- "Log out on all devices" as a separate endpoint.
- A grace window for concurrent refreshes.
- Rate limiting shared between several server processes.
- Any inventory endpoint; this spec only provides the way to protect them.
- Audit log of Employee management actions.

## Further Notes

- ADR 0001 records why access tokens are JWTs and why logout does not end them at once.
- Known trade-off, accepted: the sign-in limit counts per username, so anyone can type a wrong password 5 times and lock an Employee out of sign-in for 15 minutes. Sessions that already exist keep working. A limit per client address was not chosen because Employees of the shop likely share one network address.
- Terms follow `GLOSSARY.md`: Employee, Role, Administrator, Storekeeper, Deactivated Employee.
