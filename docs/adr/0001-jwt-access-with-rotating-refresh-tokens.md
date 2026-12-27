# Short-lived JWT access tokens with rotating refresh tokens

Employees sign in with a username and password and get two tokens. The access token is a JWT (HS256, 15 minutes) that the server checks without a database lookup. The refresh token is a random string; the database stores only its hash, one row per session. Each refresh issues a new refresh token and invalidates the old one; if an old refresh token is used again, the server revokes the whole session, because reuse means the token was likely stolen. A session ends after 7 days without a refresh and at most 30 days after sign-in.

## Considered Options

- **Opaque session token checked in the database on every request.** Simpler, and logout takes effect at once. Rejected in favour of stateless checks of access tokens.
- **JWT without refresh tokens.** Logout could not end a session without a denylist, which is the same database state with more code.

## Consequences

Logout, deactivation of an Employee, a password reset and a change of Role do not invalidate access tokens that were already issued. Those tokens keep working until they expire, for at most 15 minutes. This gap is accepted. Do not "fix" it by checking the database on every request without revisiting this decision: that removes the reason to use JWTs.
