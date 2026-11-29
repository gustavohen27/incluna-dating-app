import {
  listOwnedStoragePaths,
  type StorageBucketLister,
  type StorageEntry,
} from "./storage_inventory.ts";

function assertEquals<T>(actual: T, expected: T, message: string): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
}

function assertRejects(
  operation: () => Promise<unknown>,
  expectedMessage: string,
): Promise<void> {
  return operation().then(
    () => {
      throw new Error("Expected operation to reject");
    },
    (error: unknown) => {
      if (!(error instanceof Error) || !error.message.includes(expectedMessage)) {
        throw error;
      }
    },
  );
}

Deno.test("lists files recursively and ignores empty folders", async () => {
  const folders: Record<string, StorageEntry[]> = {
    "user-123": [
      { name: "root.jpg", id: "file-root" },
      { name: "nested", id: null },
      { name: "empty", id: null },
    ],
    "user-123/nested": [
      { name: "orphan.jpg", id: "file-orphan" },
      { name: "deeper", id: null },
    ],
    "user-123/nested/deeper": [
      { name: "deep.jpg", id: "file-deep" },
    ],
    "user-123/empty": [],
  };

  const bucket: StorageBucketLister = {
    async list(path) {
      return { data: folders[path] ?? [], error: null };
    },
  };

  const actual = (await listOwnedStoragePaths(bucket, "user-123")).sort();
  assertEquals(actual, [
    "user-123/nested/deeper/deep.jpg",
    "user-123/nested/orphan.jpg",
    "user-123/root.jpg",
  ], "recursive inventory");
});

Deno.test("paginates folders containing more than 100 entries", async () => {
  const entries = Array.from({ length: 101 }, (_, index) => ({
    name: `photo-${String(index).padStart(3, "0")}.jpg`,
    id: `file-${index}`,
  }));
  const offsets: number[] = [];

  const bucket: StorageBucketLister = {
    async list(_path, options) {
      offsets.push(options.offset);
      return {
        data: entries.slice(options.offset, options.offset + options.limit),
        error: null,
      };
    },
  };

  const actual = await listOwnedStoragePaths(bucket, "user-123");
  assertEquals(actual.length, 101, "number of discovered files");
  assertEquals(offsets, [0, 100], "pagination offsets");
});

Deno.test("fails closed when Storage listing returns an error", async () => {
  const bucket: StorageBucketLister = {
    async list() {
      return { data: null, error: new Error("permission denied") };
    },
  };

  await assertRejects(
    () => listOwnedStoragePaths(bucket, "user-123"),
    "permission denied",
  );
});

Deno.test("rejects invalid entry names instead of constructing unsafe paths", async () => {
  const bucket: StorageBucketLister = {
    async list() {
      return {
        data: [{ name: "../outside.jpg", id: "file-outside" }],
        error: null,
      };
    },
  };

  await assertRejects(
    () => listOwnedStoragePaths(bucket, "user-123"),
    "invalid entry name",
  );
});

Deno.test("rejects an invalid user folder identifier", async () => {
  const bucket: StorageBucketLister = {
    async list() {
      return { data: [], error: null };
    },
  };

  await assertRejects(
    () => listOwnedStoragePaths(bucket, "user-123/other"),
    "Invalid user folder",
  );
});

Deno.test("ignores Supabase empty folder placeholder objects", async () => {
  const bucket: StorageBucketLister = {
    async list() {
      return {
        data: [
          { name: ".emptyFolderPlaceholder", id: "placeholder-object" },
          { name: "real-photo.jpg", id: "real-photo" },
        ],
        error: null,
      };
    },
  };

  const actual = await listOwnedStoragePaths(bucket, "user-123");
  assertEquals(actual, ["user-123/real-photo.jpg"], "inventory excludes placeholder");
});
