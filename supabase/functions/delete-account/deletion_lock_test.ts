import { retryOnLockTimeout } from "./deletion_lock.ts";

Deno.test("retries PostgreSQL query_canceled until the lock becomes available", async () => {
  let attempts = 0;
  const result = await retryOnLockTimeout(async () => {
    attempts += 1;
    if (attempts < 3) {
      throw Object.assign(new Error("statement timeout"), { code: "57014" });
    }
    return "locked";
  }, 4, 0);

  if (result !== "locked") throw new Error("unexpected result");
  if (attempts !== 3) throw new Error(`expected 3 attempts, got ${attempts}`);
});

Deno.test("does not retry errors unrelated to query_canceled", async () => {
  let attempts = 0;
  const expected = Object.assign(new Error("permission denied"), { code: "42501" });

  try {
    await retryOnLockTimeout(async () => {
      attempts += 1;
      throw expected;
    }, 5, 0);
    throw new Error("expected operation to fail");
  } catch (error) {
    if (error !== expected) throw error;
  }

  if (attempts !== 1) throw new Error(`expected 1 attempt, got ${attempts}`);
});

Deno.test("stops after the configured maximum number of timeout attempts", async () => {
  let attempts = 0;

  try {
    await retryOnLockTimeout(async () => {
      attempts += 1;
      throw Object.assign(new Error("statement timeout"), { code: "57014" });
    }, 3, 0);
    throw new Error("expected operation to fail");
  } catch (error) {
    if ((error as { code?: string }).code !== "57014") throw error;
  }

  if (attempts !== 3) throw new Error(`expected 3 attempts, got ${attempts}`);
});
