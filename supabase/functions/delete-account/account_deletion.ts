export interface AccountProfile {
  id: string;
  data?: { Photos?: unknown } | null;
}

export interface AccountDeletionDependencies {
  beginDeletion(userId: string): Promise<void>;
  getProfile(userId: string): Promise<AccountProfile | null>;
  getPhotoPaths(profileId: string): Promise<string[]>;
  listStoragePaths(userId: string): Promise<string[]>;
  removeStoragePaths(paths: string[]): Promise<void>;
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
  return (
    segments.length >= 2 &&
    segments.every((segment) =>
      segment.length > 0 && segment !== "." && segment !== ".."
    ) &&
    !path.startsWith("/")
  );
}

/**
 * Executes account cleanup in explicit stages.
 * Dependencies are injected so partial failures can be tested without touching
 * Supabase or real user accounts.
 */
export async function deleteAccountData(
  userId: string,
  dependencies: AccountDeletionDependencies,
): Promise<void> {
  try {
    // This must commit before inventory starts. It waits for Storage writes
    // that already hold the account-state row lock and rejects later writes.
    await dependencies.beginDeletion(userId);
  } catch (error) {
    throw new AccountDeletionError(
      "deletion_lock",
      "Could not lock the account for deletion",
      500,
      error,
    );
  }

  let profile: AccountProfile | null;

  try {
    profile = await dependencies.getProfile(userId);
  } catch (error) {
    throw new AccountDeletionError(
      "profile_lookup",
      "Profile lookup failed",
      500,
      error,
    );
  }

  const paths = new Set<string>();

  if (profile) {
    let photoPaths: string[];
    try {
      photoPaths = await dependencies.getPhotoPaths(profile.id);
    } catch (error) {
      throw new AccountDeletionError(
        "photo_records_lookup",
        "Photo records lookup failed",
        500,
        error,
      );
    }
    for (const path of photoPaths) paths.add(path);

    const legacyPhotos = profile.data?.Photos;
    if (Array.isArray(legacyPhotos)) {
      for (const path of legacyPhotos) {
        if (path) paths.add(path);
      }
    }
  }

  let storagePaths: string[];
  try {
    storagePaths = await dependencies.listStoragePaths(userId);
  } catch (error) {
    throw new AccountDeletionError(
      "storage_inventory",
      "Storage inventory failed",
      500,
      error,
    );
  }
  for (const path of storagePaths) paths.add(path);

  const allPaths = [...paths];
  if (allPaths.some((path) => !isSafeOwnedPath(path, userId))) {
    throw new AccountDeletionError(
      "storage_path_validation",
      "A photo path failed ownership validation; no account records were deleted",
      409,
    );
  }

  try {
    for (let index = 0; index < allPaths.length; index += 100) {
      await dependencies.removeStoragePaths(allPaths.slice(index, index + 100));
    }
  } catch (error) {
    throw new AccountDeletionError(
      "storage_cleanup",
      "Storage cleanup failed",
      500,
      error,
    );
  }

  if (profile) {
    try {
      await dependencies.deleteProfile(profile.id);
    } catch (error) {
      throw new AccountDeletionError(
        "profile_delete",
        "Profile deletion failed",
        500,
        error,
      );
    }
  }

  try {
    // A missing profile is valid on retry after a previous partial Auth failure.
    await dependencies.deleteAuthUser(userId);
  } catch (error) {
    throw new AccountDeletionError(
      "auth_delete",
      "Auth deletion failed",
      500,
      error,
    );
  }
}
