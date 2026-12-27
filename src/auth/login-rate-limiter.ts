import { createHash } from "node:crypto";

const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;

export type LoginRateLimiter = ReturnType<typeof createLoginRateLimiter>;

/** Counts failed logins with a password per username, in memory. */
export function createLoginRateLimiter() {
  // Times of the failed logins, oldest first. The map is ordered by the latest failure.
  const failures = new Map<string, number[]>();

  // Hashed, because the username comes from an anonymous caller and can be very long.
  const keyOf = (username: string) =>
    createHash("sha256").update(username.toLowerCase()).digest("base64");

  const isRecent = (time: number) => Date.now() - time < WINDOW_MS;

  /** Drops usernames without a recent failure, so that the map does not grow forever. */
  function removeExpired(): void {
    for (const [key, times] of failures) {
      if (isRecent(times.at(-1)!)) return;
      failures.delete(key);
    }
  }

  return {
    isBlocked(username: string): boolean {
      const times = failures.get(keyOf(username)) ?? [];
      return times.filter(isRecent).length >= MAX_FAILURES;
    },

    recordFailure(username: string): void {
      removeExpired();
      const key = keyOf(username);
      const times = (failures.get(key) ?? []).filter(isRecent);
      // Delete first: this moves the username to the end of the map.
      failures.delete(key);
      failures.set(key, [...times, Date.now()]);
    },

    clear(username: string): void {
      failures.delete(keyOf(username));
    },
  };
}
