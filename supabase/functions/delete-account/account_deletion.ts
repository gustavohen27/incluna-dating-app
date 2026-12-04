export interface AccountProfile {
  id: string;
  data?: { Photos?: unknown } | null;
}

export interface AccountDeletionDependencies {
  beginDeletion(userId: string, attemptId: string): Promise<void>;
  renewDeletionLease?(attemptId: string): Promise<void>;
  releaseDeletionLease?(attemptId: string): Promise<void>;
  getProfile(userId: string): Promise<AccountProfile | null>;
  getPhotoPaths(profileId: string): Promise<string[]>;
  listStoragePaths(userId: string): Promise<string[]>;
  removeStoragePaths(paths: string[]): Promise<void>;
  anonymizeReports(profileId: string): Promise<void>;
  deleteProfile(profileId: string): Promise<void>;
  deleteAuthUser(userId: string): Promise<void>;
}

export class AccountDeletionError extends Error {
  constructor(
    readonly stage: string,
    message: string,
    readonly status = 500,
    readonly originalError?: unknown,
  ) {
    super(message);
    this.name = "AccountDeletionError";
  }
}

function isSafeOwnedPath(path: unknown, userId: string): path is string {
  if (typeof path !== "string" || !path.startsWith(userId + "/")) return false;
  const segments = path.split("/");
  return segments.length >= 2 &&
    segments.every((segment) => segment.length > 0 && segment !== "." && segment !== "..") &&
    !path.startsWith("/");
}

/** Runs cleanup only while this invocation owns the fenced deletion lease. */
export async function deleteAccountData(
  userId: string,
  dependencies: AccountDeletionDependencies,
): Promise<void> {
  const attemptId = crypto.randomUUID();
  try {
    await dependencies.beginDeletion(userId, attemptId);
  } catch (error) {
    if (error instanceof AccountDeletionError) throw error;
    throw new AccountDeletionError("deletion_lock", "Could not claim account deletion", 500, error);
  }

  try {
  const assertLease = async () => {
    try {
      await dependencies.renewDeletionLease?.(attemptId);
    } catch (error) {
      throw new AccountDeletionError("deletion_lock", "Deletion worker lease was lost", 409, error);
    }
  };

  let profile: AccountProfile | null;
  try {
    await assertLease();
    profile = await dependencies.getProfile(userId);
  } catch (error) {
    if (error instanceof AccountDeletionError) throw error;
    throw new AccountDeletionError("profile_lookup", "Profile lookup failed", 500, error);
  }

  const paths = new Set<string>();
  if (profile) {
    let photoPaths: string[];
    try {
      await assertLease();
      photoPaths = await dependencies.getPhotoPaths(profile.id);
    } catch (error) {
      if (error instanceof AccountDeletionError) throw error;
      throw new AccountDeletionError("photo_records_lookup", "Photo records lookup failed", 500, error);
    }
    for (const path of photoPaths) paths.add(path);
    const legacyPhotos = profile.data?.Photos;
    if (Array.isArray(legacyPhotos)) for (const path of legacyPhotos) if (path) paths.add(path);
  }

  let storagePaths: string[];
  try {
    await assertLease();
    storagePaths = await dependencies.listStoragePaths(userId);
  } catch (error) {
    if (error instanceof AccountDeletionError) throw error;
    throw new AccountDeletionError("storage_inventory", "Storage inventory failed", 500, error);
  }
  for (const path of storagePaths) paths.add(path);

  const allPaths = [...paths];
  if (allPaths.some((path) => !isSafeOwnedPath(path, userId))) {
    throw new AccountDeletionError("storage_path_validation", "A photo path failed ownership validation; no account records were deleted", 409);
  }

  try {
    for (let index = 0; index < allPaths.length; index += 100) {
      await assertLease();
      await dependencies.removeStoragePaths(allPaths.slice(index, index + 100));
    }
  } catch (error) {
    if (error instanceof AccountDeletionError) throw error;
    throw new AccountDeletionError("storage_cleanup", "Storage cleanup failed", 500, error);
  }

  if (profile) {
    try {
      await assertLease();
      await dependencies.anonymizeReports(profile.id);
    } catch (error) {
      if (error instanceof AccountDeletionError) throw error;
      throw new AccountDeletionError("report_anonymization", "Report anonymization failed", 500, error);
    }

    try {
      await assertLease();
      await dependencies.deleteProfile(profile.id);
    } catch (error) {
      if (error instanceof AccountDeletionError) throw error;
      throw new AccountDeletionError("profile_delete", "Profile deletion failed", 500, error);
    }
  }

  try {
    await assertLease();
    await dependencies.deleteAuthUser(userId);
  } catch (error) {
    if (error instanceof AccountDeletionError) throw error;
    throw new AccountDeletionError("auth_delete", "Auth deletion failed", 500, error);
  }
  } catch (error) {
    try {
      await dependencies.releaseDeletionLease?.(attemptId);
    } catch {
      // Lease expiry remains the recovery path if releasing the claim fails.
    }
    throw error;
  }
}
