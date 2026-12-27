import type { RequestHandler } from "express";
import type { AccessClaims, Sessions } from "../sessions/session.js";

declare global {
  namespace Express {
    interface Request {
      /** Set by the authentication middleware for every request after it. */
      auth?: AccessClaims;
    }
  }
}

/** Rejects every request without a valid access token in `Authorization: Bearer`. */
export function authenticate(sessions: Sessions): RequestHandler {
  return async (req, res, next) => {
    const match = /^Bearer +(\S+)$/i.exec(req.get("authorization") ?? "");
    const claims = match ? await sessions.verifyAccessToken(match[1]!) : null;
    if (!claims) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    req.auth = claims;
    next();
  };
}
