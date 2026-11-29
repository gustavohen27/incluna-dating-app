/**
 * Retries a deletion-lock operation when Postgres cancels it while waiting
 * for an in-flight Storage upload to release its row lock.
 *
 * PostgREST may cancel an individual statement before the Storage transaction
 * finishes. A fresh request can acquire the lock once that transaction commits.
 */
export async function retryOnLockTimeout<T>(
  operation: () => Promise<T>,
  maxAttempts = 8,
  delayMs = 500,
): Promise<T> {
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (code !== "57014" || attempt === maxAttempts) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }

  throw new Error("Deletion lock retry loop ended unexpectedly");
}
