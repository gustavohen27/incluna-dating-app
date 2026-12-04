import {
  AccountDeletionError,
  deleteAccountData,
  type AccountDeletionDependencies,
} from "./account_deletion.ts";

function assertEquals<T>(actual: T, expected: T, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
}

async function assertStage(
  operation: () => Promise<void>,
  expectedStage: string,
  expectedStatus = 500,
): Promise<void> {
  try {
    await operation();
  } catch (error) {
    if (!(error instanceof AccountDeletionError)) throw error;
    assertEquals(error.stage, expectedStage, "failure stage");
    assertEquals(error.status, expectedStatus, "failure status");
    return;
  }
  throw new Error(`Expected failure at stage ${expectedStage}`);
}

function makeDependencies(
  overrides: Partial<AccountDeletionDependencies> = {},
  events: string[] = [],
): AccountDeletionDependencies {
  return {
    async beginDeletion() {},
    async getProfile() {
      events.push("getProfile");
      return { id: "profile-1", data: { Photos: ["user-1/legacy.jpg"] } };
    },
    async getPhotoPaths() {
      events.push("getPhotoPaths");
      return ["user-1/registered.jpg"];
    },
    async listStoragePaths() {
      events.push("listStoragePaths");
      return ["user-1/orphan.jpg"];
    },
    async removeStoragePaths(paths) {
      events.push(`removeStoragePaths:${paths.length}`);
    },
    async anonymizeReports() {},
    async deleteProfile() {
      events.push("deleteProfile");
    },
    async deleteAuthUser() {
      events.push("deleteAuthUser");
    },
    ...overrides,
  };
}



Deno.test("anonymizes report personal data before deleting the profile", async () => {
  const events: string[] = [];
  const dependencies = makeDependencies({
    async anonymizeReports() {
      events.push("anonymizeReports");
    },
    async deleteProfile() {
      events.push("deleteProfile");
    },
    async deleteAuthUser() {
      events.push("deleteAuthUser");
    },
  });
  await deleteAccountData("user-1", dependencies);
  assertEquals(
    events,
    ["anonymizeReports", "deleteProfile", "deleteAuthUser"],
    "reports are anonymized before profile and Auth deletion",
  );
});

Deno.test("report anonymization failure prevents profile and Auth deletion", async () => {
  const events: string[] = [];
  const dependencies = makeDependencies({
    async anonymizeReports() {
      events.push("anonymizeReports");
      throw new Error("simulated report anonymization failure");
    },
    async deleteProfile() {
      events.push("deleteProfile");
    },
    async deleteAuthUser() {
      events.push("deleteAuthUser");
    },
  });
  await assertStage(
    () => deleteAccountData("user-1", dependencies),
    "report_anonymization",
  );
  assertEquals(events, ["anonymizeReports"], "profile and Auth remain untouched");
});

Deno.test("deletion lock is acquired before profile lookup", async () => {
  const events: string[] = [];
  const dependencies = makeDependencies({
    async beginDeletion() {
      events.push("beginDeletion");
    },
    async getProfile() {
      events.push("getProfile");
      return null;
    },
    async listStoragePaths() {
      events.push("listStoragePaths");
      return [];
    },
  });

  await deleteAccountData("user-1", dependencies);
  assertEquals(
    events,
    ["beginDeletion", "getProfile", "listStoragePaths"],
    "deletion lock must commit before inventory",
  );
});

Deno.test("deletion lock failure stops before profile lookup or cleanup", async () => {
  const events: string[] = [];
  const dependencies = makeDependencies({
    async beginDeletion() {
      events.push("beginDeletion");
      throw new Error("simulated deletion lock failure");
    },
    async getProfile() {
      events.push("getProfile");
      return null;
    },
  });

  await assertStage(
    () => deleteAccountData("user-1", dependencies),
    "deletion_lock",
  );
  assertEquals(events, ["beginDeletion"], "no cleanup may run without the lock");
});

Deno.test("profile lookup failure stops before every later operation", async () => {
  const events: string[] = [];
  const originalError = new Error("simulated profile lookup failure");
  const dependencies = makeDependencies({
    async getProfile() {
      events.push("getProfile");
      throw originalError;
    },
  }, events);

  try {
    await deleteAccountData("user-1", dependencies);
    throw new Error("Expected profile lookup failure");
  } catch (error) {
    if (!(error instanceof AccountDeletionError)) throw error;
    assertEquals(error.stage, "profile_lookup", "failure stage");
    assertEquals(error.originalError, originalError, "original error identity");
  }
  assertEquals(events, ["getProfile"], "no later operation may run");
});

Deno.test("photo records lookup failure stops before Storage inventory and deletion", async () => {
  const events: string[] = [];
  const dependencies = makeDependencies({
    async getPhotoPaths() {
      events.push("getPhotoPaths");
      throw new Error("simulated photo records failure");
    },
  }, events);

  await assertStage(
    () => deleteAccountData("user-1", dependencies),
    "photo_records_lookup",
  );
  assertEquals(events, ["getProfile", "getPhotoPaths"], "operation order");
});

Deno.test("rejects an unsafe legacy photo path before destructive operations", async () => {
  const events: string[] = [];
  const dependencies = makeDependencies({
    async getProfile() {
      events.push("getProfile");
      return {
        id: "profile-1",
        data: { Photos: ["another-user/legacy.jpg"] },
      };
    },
    async getPhotoPaths() {
      events.push("getPhotoPaths");
      return [];
    },
    async listStoragePaths() {
      events.push("listStoragePaths");
      return ["user-1/owned.jpg"];
    },
  }, events);

  await assertStage(
    () => deleteAccountData("user-1", dependencies),
    "storage_path_validation",
    409,
  );
  assertEquals(
    events,
    ["getProfile", "getPhotoPaths", "listStoragePaths"],
    "validation must precede destructive operations",
  );
});

Deno.test("Storage inventory failure stops before any destructive operation", async () => {
  const events: string[] = [];
  const dependencies = makeDependencies({
    async listStoragePaths() {
      events.push("listStoragePaths");
      throw new Error("simulated listing failure");
    },
  }, events);

  await assertStage(() => deleteAccountData("user-1", dependencies), "storage_inventory");
  assertEquals(events, ["getProfile", "getPhotoPaths", "listStoragePaths"], "operation order");
});

Deno.test("Storage removal failure prevents profile and Auth deletion", async () => {
  const events: string[] = [];
  const dependencies = makeDependencies({
    async removeStoragePaths() {
      events.push("removeStoragePaths");
      throw new Error("simulated remove failure");
    },
  }, events);

  await assertStage(() => deleteAccountData("user-1", dependencies), "storage_cleanup");
  assertEquals(
    events,
    ["getProfile", "getPhotoPaths", "listStoragePaths", "removeStoragePaths"],
    "operation order",
  );
});

Deno.test("profile deletion failure stops before Auth deletion", async () => {
  const events: string[] = [];
  const dependencies = makeDependencies({
    async deleteProfile() {
      events.push("deleteProfile");
      throw new Error("simulated profile failure");
    },
  }, events);

  await assertStage(() => deleteAccountData("user-1", dependencies), "profile_delete");
  assertEquals(events.at(-1), "deleteProfile", "last operation");
  assertEquals(events.includes("deleteAuthUser"), false, "Auth must not be deleted");
});

Deno.test("Auth deletion failure is reported after profile and Storage cleanup", async () => {
  const events: string[] = [];
  const dependencies = makeDependencies({
    async deleteAuthUser() {
      events.push("deleteAuthUser");
      throw new Error("simulated Auth failure");
    },
  }, events);

  await assertStage(() => deleteAccountData("user-1", dependencies), "auth_delete");
  assertEquals(events.at(-2), "deleteProfile", "profile deletion precedes Auth");
  assertEquals(events.at(-1), "deleteAuthUser", "Auth deletion is last");
});

Deno.test("missing profile is idempotent and still inventories Storage before Auth deletion", async () => {
  const events: string[] = [];
  const dependencies = makeDependencies({
    async getProfile() {
      events.push("getProfile");
      return null;
    },
  }, events);

  await deleteAccountData("user-1", dependencies);
  assertEquals(
    events,
    ["getProfile", "listStoragePaths", "removeStoragePaths:1", "deleteAuthUser"],
    "retry operation order",
  );
});

Deno.test("rejects paths outside the user's folder before destructive operations", async () => {
  const events: string[] = [];
  const dependencies = makeDependencies({
    async listStoragePaths() {
      events.push("listStoragePaths");
      return ["another-user/private.jpg"];
    },
  }, events);

  await assertStage(
    () => deleteAccountData("user-1", dependencies),
    "storage_path_validation",
    409,
  );
  assertEquals(events.includes("removeStoragePaths"), false, "Storage must not be changed");
  assertEquals(events.includes("deleteProfile"), false, "profile must not be deleted");
  assertEquals(events.includes("deleteAuthUser"), false, "Auth must not be deleted");
});

Deno.test("removes more than 100 files in batches of at most 100", async () => {
  const batchSizes: number[] = [];
  const paths = Array.from({ length: 205 }, (_, index) => `user-1/${index}.jpg`);
  const dependencies = makeDependencies({
    async getProfile() {
      return { id: "profile-1", data: { Photos: [] } };
    },
    async getPhotoPaths() {
      return [];
    },
    async listStoragePaths() {
      return paths;
    },
    async removeStoragePaths(batch) {
      batchSizes.push(batch.length);
    },
  });

  await deleteAccountData("user-1", dependencies);
  assertEquals(batchSizes, [100, 100, 5], "Storage batch sizes");
});

Deno.test("recovers on retry after profile deletion succeeds but Auth deletion fails", async () => {
  const events: string[] = [];
  let profileExists = true;
  let authExists = true;
  let storagePaths = ["user-1/photo.jpg"];
  let failFirstAuthDeletion = true;

  const dependencies: AccountDeletionDependencies = {
    async anonymizeReports() {},
    async beginDeletion() {},
    async getProfile() {
      events.push("getProfile");
      return profileExists
        ? { id: "profile-1", data: { Photos: [] } }
        : null;
    },
    async getPhotoPaths() {
      events.push("getPhotoPaths");
      return ["user-1/photo.jpg"];
    },
    async listStoragePaths() {
      events.push("listStoragePaths");
      return [...storagePaths];
    },
    async removeStoragePaths(paths) {
      events.push(`removeStoragePaths:${paths.length}`);
      const removed = new Set(paths);
      storagePaths = storagePaths.filter((path) => !removed.has(path));
    },
    async deleteProfile() {
      events.push("deleteProfile");
      profileExists = false;
    },
    async deleteAuthUser() {
      events.push("deleteAuthUser");
      if (failFirstAuthDeletion) {
        failFirstAuthDeletion = false;
        throw new Error("simulated temporary Auth failure");
      }
      authExists = false;
    },
  };

  await assertStage(
    () => deleteAccountData("user-1", dependencies),
    "auth_delete",
  );
  assertEquals(profileExists, false, "profile was deleted in first attempt");
  assertEquals(storagePaths, [], "Storage was cleaned in first attempt");
  assertEquals(authExists, true, "Auth remains after first attempt");

  await deleteAccountData("user-1", dependencies);
  assertEquals(authExists, false, "Auth is deleted on retry");
  assertEquals(
    events,
    [
      "getProfile",
      "getPhotoPaths",
      "listStoragePaths",
      "removeStoragePaths:1",
      "deleteProfile",
      "deleteAuthUser",
      "getProfile",
      "listStoragePaths",
      "deleteAuthUser",
    ],
    "retry skips the missing profile and completes Auth deletion",
  );
});

Deno.test("recovers on retry after Storage cleanup partially removes files and fails", async () => {
  const events: string[] = [];
  let profileExists = true;
  let authExists = true;
  let storagePaths = Array.from(
    { length: 205 },
    (_, index) => `user-1/${index}.jpg`,
  );
  let failFirstRemoval = true;
  const batchSizes: number[] = [];

  const dependencies: AccountDeletionDependencies = {
    async anonymizeReports() {},
    async beginDeletion() {},
    async getProfile() {
      events.push("getProfile");
      return profileExists ? { id: "profile-1", data: { Photos: [] } } : null;
    },
    async getPhotoPaths() {
      events.push("getPhotoPaths");
      return [];
    },
    async listStoragePaths() {
      events.push("listStoragePaths");
      return [...storagePaths];
    },
    async removeStoragePaths(paths) {
      events.push(`removeStoragePaths:${paths.length}`);
      batchSizes.push(paths.length);
      const requested = new Set(paths);
      if (failFirstRemoval) {
        failFirstRemoval = false;
        const partiallyRemoved = paths.slice(0, 37);
        const removed = new Set(partiallyRemoved);
        storagePaths = storagePaths.filter((path) => !removed.has(path));
        throw new Error("simulated partial Storage removal failure");
      }
      storagePaths = storagePaths.filter((path) => !requested.has(path));
    },
    async deleteProfile() {
      events.push("deleteProfile");
      profileExists = false;
    },
    async deleteAuthUser() {
      events.push("deleteAuthUser");
      authExists = false;
    },
  };

  await assertStage(
    () => deleteAccountData("user-1", dependencies),
    "storage_cleanup",
  );
  assertEquals(storagePaths.length, 168, "some Storage files remain after failure");
  assertEquals(profileExists, true, "profile remains after Storage failure");
  assertEquals(authExists, true, "Auth remains after Storage failure");

  await deleteAccountData("user-1", dependencies);
  assertEquals(storagePaths, [], "retry removes all remaining Storage files");
  assertEquals(profileExists, false, "profile is deleted after Storage cleanup");
  assertEquals(authExists, false, "Auth is deleted last");
  assertEquals(batchSizes, [100, 100, 68], "retry processes remaining files in batches");
});


Deno.test("recovers on retry after profile deletion fails and Storage paths are already absent", async () => {
  const events: string[] = [];
  let profileExists = true;
  let authExists = true;
  let storagePaths = ["user-1/photo.jpg"];
  let failFirstProfileDeletion = true;
  let removalCalls = 0;

  const dependencies: AccountDeletionDependencies = {
    async anonymizeReports() {},
    async beginDeletion() {},
    async getProfile() {
      events.push("getProfile");
      return profileExists
        ? { id: "profile-1", data: { Photos: [] } }
        : null;
    },
    async getPhotoPaths() {
      events.push("getPhotoPaths");
      // The database record remains while profile deletion is failing.
      return ["user-1/photo.jpg"];
    },
    async listStoragePaths() {
      events.push("listStoragePaths");
      return [...storagePaths];
    },
    async removeStoragePaths(paths) {
      events.push(`removeStoragePaths:${paths.length}`);
      removalCalls += 1;
      // Model an idempotent Storage API: deleting an already-absent path
      // succeeds without changing anything.
      const requested = new Set(paths);
      storagePaths = storagePaths.filter((path) => !requested.has(path));
    },
    async deleteProfile() {
      events.push("deleteProfile");
      if (failFirstProfileDeletion) {
        failFirstProfileDeletion = false;
        throw new Error("simulated temporary profile deletion failure");
      }
      profileExists = false;
    },
    async deleteAuthUser() {
      events.push("deleteAuthUser");
      authExists = false;
    },
  };

  await assertStage(
    () => deleteAccountData("user-1", dependencies),
    "profile_delete",
  );
  assertEquals(storagePaths, [], "Storage is cleaned before profile failure");
  assertEquals(profileExists, true, "profile remains after first attempt");
  assertEquals(authExists, true, "Auth remains after first attempt");

  await deleteAccountData("user-1", dependencies);
  assertEquals(removalCalls, 2, "retry repeats removal for the stale photo record");
  assertEquals(storagePaths, [], "repeated removal leaves Storage empty");
  assertEquals(profileExists, false, "profile is deleted on retry");
  assertEquals(authExists, false, "Auth is deleted after profile deletion");
  assertEquals(
    events,
    [
      "getProfile",
      "getPhotoPaths",
      "listStoragePaths",
      "removeStoragePaths:1",
      "deleteProfile",
      "getProfile",
      "getPhotoPaths",
      "listStoragePaths",
      "removeStoragePaths:1",
      "deleteProfile",
      "deleteAuthUser",
    ],
    "retry repeats cleanup safely before completing deletion",
  );
});

Deno.test("a second deletion worker is rejected while the first owns the lease", async () => {
  let claimedAttempt: string | null = null;
  let releaseProfileLookup!: () => void;
  let profileLookupStarted!: () => void;
  const lookupStarted = new Promise<void>((resolve) => {
    profileLookupStarted = resolve;
  });
  const holdLookup = new Promise<void>((resolve) => {
    releaseProfileLookup = resolve;
  });

  const dependencies: AccountDeletionDependencies = {
    async anonymizeReports() {},
    async beginDeletion(_userId, attemptId) {
      if (claimedAttempt !== null) {
        throw new AccountDeletionError(
          "deletion_lock",
          "Account deletion is already in progress",
          409,
        );
      }
      claimedAttempt = attemptId;
    },
    async renewDeletionLease(attemptId) {
      if (claimedAttempt !== attemptId) throw new Error("lease lost");
    },
    async releaseDeletionLease(attemptId) {
      if (claimedAttempt === attemptId) claimedAttempt = null;
    },
    async getProfile() {
      profileLookupStarted();
      await holdLookup;
      return null;
    },
    async getPhotoPaths() {
      return [];
    },
    async listStoragePaths() {
      return [];
    },
    async removeStoragePaths() {},
    async deleteProfile() {},
    async deleteAuthUser() {
      claimedAttempt = null; // model account_deletion_state ON DELETE CASCADE
    },
  };

  const firstWorker = deleteAccountData("user-1", dependencies);
  await lookupStarted;
  await assertStage(
    () => deleteAccountData("user-1", dependencies),
    "deletion_lock",
    409,
  );
  releaseProfileLookup();
  await firstWorker;
  assertEquals(claimedAttempt, null, "successful worker completes without a held lease");
});

Deno.test("failed cleanup releases only the lease owned by that worker", async () => {
  let activeAttempt: string | null = null;
  let claimedAttempt: string | null = null;
  let releasedAttempt: string | null = null;
  const dependencies: AccountDeletionDependencies = {
    async anonymizeReports() {},
    async beginDeletion(_userId, attemptId) {
      activeAttempt = attemptId;
      claimedAttempt = attemptId;
    },
    async renewDeletionLease(attemptId) {
      if (activeAttempt !== attemptId) throw new Error("lease lost");
    },
    async releaseDeletionLease(attemptId) {
      releasedAttempt = attemptId;
      if (activeAttempt === attemptId) activeAttempt = null;
    },
    async getProfile() {
      throw new Error("simulated profile lookup failure");
    },
    async getPhotoPaths() { return []; },
    async listStoragePaths() { return []; },
    async removeStoragePaths() {},
    async deleteProfile() {},
    async deleteAuthUser() {},
  };

  await assertStage(
    () => deleteAccountData("user-1", dependencies),
    "profile_lookup",
  );
  if (!releasedAttempt) throw new Error("failed worker did not release its lease");
  assertEquals(activeAttempt, null, "owned lease is released");
  assertEquals(releasedAttempt, claimedAttempt, "release uses the same attempt token that claimed the lease");
});
