/** True if the body is a JSON object with exactly these fields. Check their types yourself. */
export function hasExactKeys<Key extends string>(
  body: unknown,
  keys: readonly Key[],
): body is Record<Key, unknown> {
  if (typeof body !== "object" || body === null) return false;
  const actual = Object.keys(body);
  return actual.length === keys.length && keys.every((key) => actual.includes(key));
}
