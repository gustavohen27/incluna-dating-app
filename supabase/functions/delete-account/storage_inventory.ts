export interface StorageEntry {
  name?: string;
  id?: string | null;
}

export interface StorageListResult {
  data: StorageEntry[] | null;
  error: unknown | null;
}

export interface StorageBucketLister {
  list(
    path: string,
    options: {
      limit: number;
      offset: number;
      sortBy: { column: string; order: "asc" | "desc" };
    },
  ): Promise<StorageListResult>;
}

/**
 * Inventories every file below one user's Storage folder.
 * This function only lists objects; it never uploads or removes anything.
 */
export async function listOwnedStoragePaths(
  bucket: StorageBucketLister,
  userId: string,
): Promise<string[]> {
  if (!userId || userId.includes("/") || userId === "." || userId === "..") {
    throw new Error("Invalid user folder");
  }

  const paths = new Set<string>();
  const visitedFolders = new Set<string>();

  async function walk(folderPath: string, depth: number): Promise<void> {
    if (depth > 20) {
      throw new Error("Storage folder nesting limit exceeded");
    }
    if (visitedFolders.has(folderPath)) return;
    visitedFolders.add(folderPath);

    let offset = 0;
    while (true) {
      const { data, error } = await bucket.list(folderPath, {
        limit: 100,
        offset,
        sortBy: { column: "name", order: "asc" },
      });
      if (error) throw error;

      const entries = data ?? [];
      for (const entry of entries) {
        if (
          typeof entry.name !== "string" ||
          entry.name.length === 0 ||
          entry.name.includes("/") ||
          entry.name === "." ||
          entry.name === ".."
        ) {
          throw new Error("Storage listing returned an invalid entry name");
        }

        // Supabase Storage may expose this zero-byte marker as an object when
        // a folder is empty. It is not a user photo and must not enter cleanup.
        if (entry.name === ".emptyFolderPlaceholder") continue;

        const entryPath = `${folderPath}/${entry.name}`;
        if (entry.id === null) {
          await walk(entryPath, depth + 1);
        } else {
          paths.add(entryPath);
        }
      }

      if (entries.length < 100) break;
      offset += entries.length;
    }
  }

  await walk(userId, 0);
  return [...paths];
}
