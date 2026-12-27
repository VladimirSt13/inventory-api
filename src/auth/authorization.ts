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

/**
 * Puts the authorization check in front of the handlers of every route in `router`,
 * nested routers included. Call it once, after all routes are added.
 *
 * The check runs only when a route matches, so an unknown route still gets 404.
 * It covers routes (`router.get`, `router.post`, ...), not handlers added with
 * `router.use`; do not answer requests from those.
 */
export function authorizeRoutes(router: Router): void {
  for (const layer of router.stack) {
    if (!layer.route) {
      if ("stack" in layer.handle) authorizeRoutes(layer.handle as Router);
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
        const reason = refusal(req.auth, routeMarkers[i]!);
        if (reason) {
          res.status(403).json({ error: reason });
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
  auth: AccessClaims | undefined,
  route: { openToStorekeepers: boolean; openWithTemporaryPassword: boolean },
): string | null {
  if (auth?.passwordChangeRequired && !route.openWithTemporaryPassword) {
    return "Password change required";
  }
  if (auth?.role !== "administrator" && !route.openToStorekeepers) return "Forbidden";
  return null;
}
