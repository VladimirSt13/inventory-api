const MIN_JWT_SECRET_LENGTH = 32;

/** Reads JWT_SECRET. Throws if it is missing or shorter than 32 characters. */
export function readJwtSecret(env: NodeJS.ProcessEnv): string {
  const secret = env.JWT_SECRET;
  if (!secret || secret.length < MIN_JWT_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET must be set and have at least ${MIN_JWT_SECRET_LENGTH} characters.`,
    );
  }
  return secret;
}
