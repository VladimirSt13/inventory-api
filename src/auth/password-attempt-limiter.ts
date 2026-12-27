import { createHash } from "node:crypto";

const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;

export type PasswordAttemptLimiter = ReturnType<typeof createPasswordAttemptLimiter>;

/**
 * Counts wrong passwords in memory. The caller chooses what names the Employee: the
 * username (in any letter case) at login, the id when they change their own password.
 */
export function createPasswordAttemptLimiter() {
  // Times of the failures, oldest first. The map is ordered by the latest failure.
  const failures = new Map<string, number[]>();

  // Hashed, because a username comes from an anonymous caller and can be very long.
  const keyOf = (name: string) =>
    createHash("sha256").update(name.toLowerCase()).digest("base64");

  const isRecent = (time: number) => Date.now() - time < WINDOW_MS;

  /** Drops names without a recent failure, so that the map does not grow forever. */
  function removeExpired(): void {
    for (const [key, times] of failures) {
      if (isRecent(times.at(-1)!)) return;
      failures.delete(key);
    }
  }

  return {
    isBlocked(name: string): boolean {
      const times = failures.get(keyOf(name)) ?? [];
      return times.filter(isRecent).length >= MAX_FAILURES;
    },

    /** Returns a function that takes this failure back. */
    recordFailure(name: string): () => void {
      removeExpired();
      const key = keyOf(name);
      const now = Date.now();
      const times = (failures.get(key) ?? []).filter(isRecent);
      // Delete first: this moves the name to the end of the map.
      failures.delete(key);
      failures.set(key, [...times, now]);
      return () => {
        const rest = [...(failures.get(key) ?? [])];
        const index = rest.indexOf(now);
        if (index === -1) return; // Expired or cleared.
        rest.splice(index, 1);
        if (rest.length > 0) failures.set(key, rest);
        else failures.delete(key);
      };
    },

    clear(name: string): void {
      failures.delete(keyOf(name));
    },
  };
}
