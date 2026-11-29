import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error(
    "Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment before running this check.",
  );
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const bucket = supabase.storage.from("photos");
const folder = crypto.randomUUID();
const fileName = "remove-idempotency-probe.txt";
const path = `${folder}/${fileName}`;
const payload = new Blob(
  ["Incluna Storage remove idempotency probe. Safe to delete."],
  { type: "text/plain" },
);

let uploaded = false;

try {
  const upload = await bucket.upload(path, payload, {
    contentType: "text/plain",
    upsert: false,
  });
  if (upload.error) {
    throw new Error(`Probe upload failed: ${upload.error.message}`);
  }
  uploaded = true;
  console.log("PASS: temporary probe file uploaded.");

  const firstRemoval = await bucket.remove([path]);
  if (firstRemoval.error) {
    throw new Error(
      `First removal failed: ${firstRemoval.error.message}`,
    );
  }
  console.log("PASS: first removal succeeded.");

  const secondRemoval = await bucket.remove([path]);
  if (secondRemoval.error) {
    throw new Error(
      `Second removal of the already-absent path failed: ${secondRemoval.error.message}`,
    );
  }
  console.log("PASS: second removal of the already-absent path succeeded.");

  const listing = await bucket.list(folder, { limit: 100 });
  if (listing.error) {
    throw new Error(`Post-check listing failed: ${listing.error.message}`);
  }
  if ((listing.data ?? []).some((entry) => entry.name === fileName)) {
    throw new Error("Probe file still exists after both removal calls.");
  }
  console.log("PASS: probe file is absent from Storage.");
  console.log("RESULT: repeated removal succeeded for a missing object.");
} finally {
  if (uploaded) {
    const cleanup = await bucket.remove([path]);
    if (cleanup.error) {
      throw new Error(
        `Final safety cleanup failed for temporary probe: ${cleanup.error.message}`,
      );
    }
    console.log("Safety cleanup completed.");
  }
}
