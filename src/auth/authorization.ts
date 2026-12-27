import type { NextFunction, Request, Response, Router } from "express";
import type { AccessClaims } from "../sessions/session.js";

/**
 * Marker: opens a route to Storekeepers. Put it before the handler:
 * `router.get("/path", openToStorekeepers, handler)`. A route without it is
 * for Administrators only. It does nothing itself; `authorizeRoutes` looks for it.
 */
export function openToStorekeepers(_req: unknown, _res: unknown, next: () => void): void {
  next();
}

/**
 * Marker: keeps a route open to an Employee who has not changed a temporary password yet.
 * It does not replace `openToStorekeepers`; the Role is checked as well.
 */
export function openWithTemporaryPassword(_req: unknown, _res: unknown, next: () => void): void {
  next();
}

/** What the database says now, whatever the access token says. */
export type CurrentState = {
  isActiveAdministrator: (employeeId: number) => boolean;
  isSessionActive: (sessionId: number) => boolean;
};

/**
 * Puts the authorization check in front of the handlers of every route in `router`,
 * nested routers included. Call it once, after all routes are added.
 *
 * The check runs only when a route matches, so an unknown route still gets 404.
 * It covers routes (`router.get`, `router.post`, ...), not handlers added with
 * `router.use`; do not answer requests from those.
 *
 * `current` reads the state in the database. It is asked only on routes for Administrators:
 * an old access token must not be enough to manage Employees, or a Deactivated Employee
 * could activate themselves with it (ADR 0001).
 */
export function authorizeRoutes(router: Router, current: CurrentState): void {
  for (const layer of router.stack) {
    if (!layer.route) {
      if ("stack" in layer.handle) {
        authorizeRoutes(layer.handle as Router, current);
      }
      continue;
    }
    const handlers = layer.route.stack;
    const routeMarkers = handlers.map(({ method }) => {
      // One route can have several methods, each with its own markers.
      // A handler added with `.all` has no method and counts for every method.
      const markers = handlers
        .filter((other) => !other.method || other.method === method)
        .map((other) => other.handle as unknown);
      return {
        openToStorekeepers: markers.includes(openToStorekeepers),
        openWithTemporaryPassword: markers.includes(openWithTemporaryPassword),
      };
    });
    handlers.forEach((handler, i) => {
      const original = handler.handle;
      if (original.length > 3) return; // An error handler; it runs only after a check.
      handler.handle = (req: Request, res: Response, next: NextFunction) => {
        const refused = refusal(req.auth!, routeMarkers[i]!, current);
        if (refused) {
          res.status(refused.status).json({ error: refused.error });
          return;
        }
        // Returned, so that Express sees the rejection of an async handler.
        return original(req, res, next);
      };
    });
  }
}

/** Why the caller may not use a route with these markers, or null. The first reason wins. */
function refusal(
  auth: AccessClaims,
  route: { openToStorekeepers: boolean; openWithTemporaryPassword: boolean },
  current: CurrentState,
): { status: number; error: string } | null {
  if (auth.passwordChangeRequired && !route.openWithTemporaryPassword) {
    return { status: 403, error: "Password change required" };
  }
  if (route.openToStorekeepers) return null;
  if (auth.role !== "administrator" || !current.isActiveAdministrator(auth.employeeId)) {
    return { status: 403, error: "Forbidden" };
  }
  // 401 tells the client to sign in again.
  if (!current.isSessionActive(auth.sessionId)) return { status: 401, error: "Unauthorized" };
  return null;
}
