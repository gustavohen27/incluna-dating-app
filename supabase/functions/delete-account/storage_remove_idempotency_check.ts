import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.");
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const bucket = supabase.storage.from("photos");
const folder = crypto.randomUUID();
const fileName = "remove-idempotency-probe.jpg";
const path = `${folder}/${fileName}`;

// Minimal JPEG byte sequence used only as a temporary Storage probe.
const jpegBytes = Uint8Array.from([
  0xff, 0xd8, 0xff, 0xdb, 0x00, 0x43, 0x00,
  0x08, 0x06, 0x06, 0x07, 0x06, 0x05, 0x08,
  0x07, 0x07, 0x07, 0x09, 0x09, 0x08, 0x0a,
  0x0c, 0x14, 0x0d, 0x0c, 0x0b, 0x0b, 0x0c,
  0x19, 0x12, 0x13, 0x0f, 0x14, 0x1d, 0x1a,
  0x1f, 0x1e, 0x1d, 0x1a, 0x1c, 0x1c, 0x20,
  0x24, 0x2e, 0x27, 0x20, 0x22, 0x2c, 0x23,
  0x1c, 0x1c, 0x28, 0x37, 0x29, 0x2c, 0x30,
  0x31, 0x34, 0x34, 0x34, 0x1f, 0x27, 0x39,
  0x3d, 0x38, 0x32, 0x3c, 0x2e, 0x33, 0x34,
  0x32, 0xff, 0xd9,
]);

let uploaded = false;

try {
  const upload = await bucket.upload(
    path,
    new Blob([jpegBytes], { type: "image/jpeg" }),
    { contentType: "image/jpeg", upsert: false },
  );

  if (upload.error) {
    throw new Error(`Probe upload failed: ${upload.error.message}`);
  }

  uploaded = true;
  console.log("PASS: temporary probe file uploaded.");

  const first = await bucket.remove([path]);
  if (first.error) {
    throw new Error(`First removal failed: ${first.error.message}`);
  }
  console.log("PASS: first removal succeeded.");

  const second = await bucket.remove([path]);
  if (second.error) {
    throw new Error(`Second removal failed: ${second.error.message}`);
  }
  console.log("PASS: second removal of an absent path succeeded.");

  const listing = await bucket.list(folder, { limit: 100 });
  if (listing.error) {
    throw new Error(`Post-check listing failed: ${listing.error.message}`);
  }

  if ((listing.data ?? []).some((entry) => entry.name === fileName)) {
    throw new Error("Probe file still exists.");
  }

  console.log("PASS: probe file is absent from Storage.");
  console.log("RESULT: repeated removal succeeded.");
} finally {
  if (uploaded) {
    const cleanup = await bucket.remove([path]);
    if (cleanup.error) {
      throw new Error(`Safety cleanup failed: ${cleanup.error.message}`);
    }
    console.log("Safety cleanup completed.");
  }
}
