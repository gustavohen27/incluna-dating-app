#!/usr/bin/env python3
"""Authenticated HTTP/RLS tests for Incluna profile photos and Storage.

Pinned to disposable profile 97 (owner) and existing test profile 89 (visitor).
Creates one tiny synthetic PNG and one temporary profile_photos row, then
removes both and any temporary block in finally. Never touches the three
pre-existing photos or profile values.

Credentials are requested locally with getpass. Use only a publishable key.
"""
import getpass
import sys
import uuid
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from supabase import create_client

PROJECT_URL = "https://jgxkfuwucshbvfbexrtl.supabase.co"

OWNER_EMAIL = "capes61845@jobkeeping.com"
OWNER_USER_ID = "c78678bb-e155-49a1-8593-05bd4cfea829"
OWNER_PROFILE_ID = 97
EXPECTED_EXISTING_PHOTO_IDS = {43, 44, 45}

VISITOR_EMAIL = "teste7@gmail.com"
VISITOR_USER_ID = "db7d3a1d-2961-4828-a925-846de0936a6a"
VISITOR_PROFILE_ID = 89

BUCKET = "photos"
# A valid 1x1 transparent PNG. This is generated test content, not a personal image.
PNG_BYTES = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000b49444154789c6360000200000500017a5eab3f0000000049454e44ae426082"
)


def fail(message):
    raise RuntimeError(message)


def login(email, user_id, password, publishable_key):
    client = create_client(PROJECT_URL, publishable_key)
    response = client.auth.sign_in_with_password({"email": email, "password": password})
    user = getattr(response, "user", None)
    session = getattr(response, "session", None)
    if (
        user is None
        or str(getattr(user, "id", "")) != user_id
        or str(getattr(user, "email", "")).lower() != email
        or session is None
        or not getattr(session, "access_token", None)
    ):
        fail(f"Authenticated identity did not match pinned account {email}.")
    return client


def table_rows(client, table, columns, **filters):
    query = client.table(table).select(columns)
    for key, value in filters.items():
        query = query.eq(key, value)
    return query.execute().data or []


def normalize_ids(values):
    result = set()
    for value in values or []:
        item = next(iter(value.values())) if isinstance(value, dict) else value
        result.add(int(item))
    return result


def expect_storage_denied(client, path, label):
    try:
        data = client.storage.from_(BUCKET).download(path)
    except Exception:
        print(f"PASS: {label}.")
        return
    fail(f"CRITICAL: Storage download unexpectedly succeeded for {label}; "
         f"received {len(data) if data is not None else 0} bytes.")


def main():
    url = input(f"Supabase project URL [{PROJECT_URL}]: ").strip() or PROJECT_URL
    if url.rstrip("/") != PROJECT_URL:
        fail("Safety stop: this script is pinned to the Incluna production project.")

    key = getpass.getpass("Supabase publishable key (hidden): ").strip()
    if not key.startswith("sb_publishable_"):
        fail("Use the publishable key only; never use a secret/service_role key.")

    owner_password = getpass.getpass(f"Password for {OWNER_EMAIL} (hidden): ")
    visitor_password = getpass.getpass(f"Password for {VISITOR_EMAIL} (hidden): ")
    if not owner_password or not visitor_password:
        fail("Both account passwords are required.")

    owner = login(OWNER_EMAIL, OWNER_USER_ID, owner_password, key)
    visitor = login(VISITOR_EMAIL, VISITOR_USER_ID, visitor_password, key)

    own_profile = table_rows(
        owner, "people", "id,user_id", id=OWNER_PROFILE_ID, user_id=OWNER_USER_ID
    )
    visitor_profile = table_rows(
        visitor, "people", "id,user_id", id=VISITOR_PROFILE_ID, user_id=VISITOR_USER_ID
    )
    if len(own_profile) != 1 or len(visitor_profile) != 1:
        fail("A pinned profile is missing or no longer belongs to its expected account.")

    existing = table_rows(
        owner, "profile_photos", "id,path,is_public,position",
        profile_id=OWNER_PROFILE_ID,
    )
    existing_ids = {int(row["id"]) for row in existing}
    if existing_ids != EXPECTED_EXISTING_PHOTO_IDS or len(existing) != 3:
        fail("Safety stop: profile 97's existing photo metadata differs from the "
             "verified baseline (IDs 43, 44, 45). No changes were made.")
    if any(row.get("is_public") for row in existing):
        fail("Safety stop: a pre-existing photo is public; refusing to alter this profile.")
    if len(existing) >= 6:
        fail("Safety stop: profile 97 has reached the six-photo limit.")

    # hidden_ids reports both incoming and outgoing blocks. Refuse to reuse a pair
    # that already has a relationship.
    if VISITOR_PROFILE_ID in normalize_ids(visitor.rpc("hidden_ids").execute().data):
        fail("Safety stop: visitor already has a block relationship with profile 97.")
    if OWNER_PROFILE_ID in normalize_ids(owner.rpc("hidden_ids").execute().data):
        fail("Safety stop: owner already has a block relationship with profile 89.")

    nonce = uuid.uuid4().hex
    path = f"{OWNER_USER_ID}/storage-rls-{nonce}.png"
    blocked_path = f"{OWNER_USER_ID}/storage-blocked-{nonce}.png"
    probe_path = f"{OWNER_USER_ID}/storage-cross-account-{nonce}.png"
    uploaded = False
    metadata_id = None
    blocked_uploaded = False
    blocked_metadata_id = None
    block_created = False
    cleanup_errors = []

    try:
        # Upload the one synthetic object under its owner's UUID prefix.
        owner.storage.from_(BUCKET).upload(
            path, PNG_BYTES,
            file_options={"content-type": "image/png", "upsert": "false"},
        )
        uploaded = True
        print("PASS: owner can upload a new object to their own Storage folder.")

        # The metadata INSERT policy requires is_public=false.
        inserted = (
            owner.table("profile_photos")
            .insert({
                "profile_id": OWNER_PROFILE_ID,
                "path": path,
                "is_public": False,
                "position": 3,
            })
            .select("id,path,is_public")
            .execute().data or []
        )
        if len(inserted) != 1 or inserted[0].get("is_public") is not False:
            fail("Owner could not create private photo metadata.")
        metadata_id = inserted[0]["id"]
        print("PASS: owner can register the uploaded photo as private.")

        # Owner can read private content; another active account cannot.
        owner_bytes = owner.storage.from_(BUCKET).download(path)
        if owner_bytes != PNG_BYTES:
            fail("Owner download did not return the exact synthetic test image.")
        print("PASS: owner can download their own private photo.")

        expect_storage_denied(visitor, path, "private photo is hidden from another account")

        cross_select = table_rows(
            visitor, "profile_photos", "id,path",
            id=metadata_id, profile_id=OWNER_PROFILE_ID,
        )
        if cross_select:
            fail("CRITICAL: visitor SELECT exposed another account's photo metadata.")
        print("PASS: cross-account profile_photos SELECT returns no rows.")

        # Cross-account metadata writes must affect zero rows.
        cross_update = (
            visitor.table("profile_photos")
            .update({"is_public": True})
            .eq("id", metadata_id)
            .select("id")
            .execute().data or []
        )
        if cross_update:
            fail("CRITICAL: visitor changed another account's photo metadata.")
        cross_delete = (
            visitor.table("profile_photos")
            .delete()
            .eq("id", metadata_id)
            .select("id")
            .execute().data or []
        )
        if cross_delete:
            fail("CRITICAL: visitor deleted another account's photo metadata.")
        print("PASS: cross-account metadata UPDATE and DELETE are denied.")

        # A visitor must not be able to upload into the owner's UUID folder.
        probe_uploaded = False
        try:
            visitor.storage.from_(BUCKET).upload(
                probe_path, PNG_BYTES,
                file_options={"content-type": "image/png", "upsert": "false"},
            )
            probe_uploaded = True
        except Exception:
            pass
        if probe_uploaded:
            try:
                owner.storage.from_(BUCKET).remove([probe_path])
            finally:
                fail("CRITICAL: visitor uploaded an object into the owner's Storage folder.")
        print("PASS: cross-account Storage upload into the owner's folder is denied.")

        # Owner publishes only this temporary synthetic photo.
        published = (
            owner.table("profile_photos")
            .update({"is_public": True})
            .eq("id", metadata_id)
            .select("id,is_public")
            .execute().data or []
        )
        if len(published) != 1 or published[0].get("is_public") is not True:
            fail("Owner could not publish the temporary synthetic photo.")
        print("PASS: owner can change their own photo metadata to public.")

        # The Storage SELECT policy calls can_view_profile_photo(path).
        visitor_bytes = visitor.storage.from_(BUCKET).download(path)
        if visitor_bytes != PNG_BYTES:
            fail("Another active account could not download the public synthetic photo.")
        allowed = visitor.rpc(
            "can_view_profile_photo", {"object_name": path}
        ).execute().data
        if allowed is not True:
            fail("can_view_profile_photo did not authorize the public photo.")
        print("PASS: another active account can download a public photo.")

        # A block in either direction must hide the public photo.
        block_rows = (
            visitor.table("blocks")
            .insert({"blocker_id": VISITOR_PROFILE_ID, "blocked_id": OWNER_PROFILE_ID})
            .select("blocker_id,blocked_id")
            .execute().data or []
        )
        if len(block_rows) != 1:
            fail("Visitor could not create the temporary block used for the access test.")
        block_created = True
        # The visitor already downloaded `path` while it was public. A CDN may
        # reuse a previously cached response for that same URL, so do not use
        # that URL to test revocation. First verify the authorization helper,
        # then test Storage against a fresh object path that has never been read.
        blocked_allowed = visitor.rpc(
            "can_view_profile_photo", {"object_name": path}
        ).execute().data
        if blocked_allowed is not False:
            fail("can_view_profile_photo did not reject a blocked viewer.")

        owner.storage.from_(BUCKET).upload(
            blocked_path, PNG_BYTES,
            file_options={"content-type": "image/png", "upsert": "false"},
        )
        blocked_uploaded = True
        blocked_inserted = (
            owner.table("profile_photos")
            .insert({
                "profile_id": OWNER_PROFILE_ID,
                "path": blocked_path,
                "is_public": False,
                "position": 4,
            })
            .select("id,path")
            .execute().data or []
        )
        if len(blocked_inserted) != 1:
            fail("Could not register the fresh blocked-photo fixture.")
        blocked_metadata_id = blocked_inserted[0]["id"]
        blocked_published = (
            owner.table("profile_photos")
            .update({"is_public": True})
            .eq("id", blocked_metadata_id)
            .select("id,is_public")
            .execute().data or []
        )
        if len(blocked_published) != 1 or blocked_published[0].get("is_public") is not True:
            fail("Could not publish the fresh blocked-photo fixture.")
        expect_storage_denied(
            visitor, blocked_path,
            "a block denies access to a fresh, uncached public photo",
        )
        print("PASS: block relationship denies public photo access on a fresh Storage object.")

        removed_block = (
            visitor.table("blocks")
            .delete()
            .eq("blocker_id", VISITOR_PROFILE_ID)
            .eq("blocked_id", OWNER_PROFILE_ID)
            .select("blocker_id")
            .execute().data or []
        )
        if len(removed_block) != 1:
            fail("Could not remove the temporary block.")
        block_created = False
        print("PASS: temporary block was removed.")

        # Revoke public access; owner must retain access.
        made_private = (
            owner.table("profile_photos")
            .update({"is_public": False})
            .eq("id", metadata_id)
            .select("id,is_public")
            .execute().data or []
        )
        if len(made_private) != 1 or made_private[0].get("is_public") is not False:
            fail("Owner could not make the temporary photo private again.")
        revoked_allowed = visitor.rpc(
            "can_view_profile_photo", {"object_name": path}
        ).execute().data
        if revoked_allowed is not False:
            fail("can_view_profile_photo still authorizes the visitor after publication was revoked.")
        if owner.storage.from_(BUCKET).download(path) != PNG_BYTES:
            fail("Owner lost access after making their photo private.")
        print("PASS: publication revocation is enforced by the authorization helper; owner retains access.")
        print("INFO: a visitor who downloaded this URL while public may still receive the cached response until its JWT/CDN cache expires. This is documented Supabase behavior, not a fresh authorization decision.")

        # Storage DELETE by a different account must not remove the object.
        visitor_delete_denied = False
        try:
            visitor.storage.from_(BUCKET).remove([path])
        except Exception:
            visitor_delete_denied = True
        still_exists = owner.storage.from_(BUCKET).download(path) == PNG_BYTES
        if not visitor_delete_denied and not still_exists:
            fail("CRITICAL: visitor deleted the owner's Storage object.")
        if not still_exists:
            fail("CRITICAL: test object disappeared during cross-account delete probe.")
        print("PASS: cross-account Storage DELETE is denied.")

        # Owner deletes its own metadata and object.
        deleted_rows = (
            owner.table("profile_photos")
            .delete()
            .eq("id", metadata_id)
            .select("id")
            .execute().data or []
        )
        if len(deleted_rows) != 1:
            fail("Owner could not delete their own temporary photo metadata.")
        metadata_id = None
        print("PASS: owner can delete their own photo metadata.")

        owner.storage.from_(BUCKET).remove([path])
        uploaded = False
        print("PASS: owner can delete their own Storage object.")

    finally:
        if block_created:
            try:
                visitor.table("blocks").delete().eq(
                    "blocker_id", VISITOR_PROFILE_ID
                ).eq("blocked_id", OWNER_PROFILE_ID).execute()
            except Exception as error:
                cleanup_errors.append(f"temporary block cleanup failed: {error}")
        if blocked_metadata_id is not None:
            try:
                owner.table("profile_photos").delete().eq("id", blocked_metadata_id).execute()
            except Exception as error:
                cleanup_errors.append(f"blocked-photo metadata cleanup failed: {error}")
        if metadata_id is not None:
            try:
                owner.table("profile_photos").delete().eq("id", metadata_id).execute()
            except Exception as error:
                cleanup_errors.append(f"temporary metadata cleanup failed: {error}")
        if blocked_uploaded:
            try:
                owner.storage.from_(BUCKET).remove([blocked_path])
            except Exception as error:
                cleanup_errors.append(f"blocked-photo Storage cleanup failed: {error}")
        if uploaded:
            try:
                owner.storage.from_(BUCKET).remove([path])
            except Exception as error:
                cleanup_errors.append(f"temporary Storage object cleanup failed: {error}")
        # Also clean a probe object if a policy regression unexpectedly allowed it.
        try:
            owner.storage.from_(BUCKET).remove([probe_path])
        except Exception as error:
            cleanup_errors.append(f"cross-account probe cleanup failed: {error}")

    if cleanup_errors:
        fail("CRITICAL: cleanup requires attention: " + "; ".join(cleanup_errors))

    remaining = table_rows(
        owner, "profile_photos", "id,path",
        profile_id=OWNER_PROFILE_ID, path=path,
    )
    blocked_remaining = table_rows(
        owner, "profile_photos", "id,path",
        profile_id=OWNER_PROFILE_ID, path=blocked_path,
    )
    if remaining or blocked_remaining:
        fail("CRITICAL: temporary photo metadata remains after cleanup.")
    # Do not verify deletion with download(): authenticated Storage responses
    # can remain in the CDN/browser cache after the object has been removed.
    # List the owner's folder instead; list() queries object metadata, not file bytes.
    remaining_objects = owner.storage.from_(BUCKET).list(
        OWNER_USER_ID, {"search": f"storage-rls-{nonce}.png"}
    )
    blocked_objects = owner.storage.from_(BUCKET).list(
        OWNER_USER_ID, {"search": f"storage-blocked-{nonce}.png"}
    )
    if any(item.get("name") == f"storage-rls-{nonce}.png" for item in remaining_objects):
        fail("CRITICAL: temporary Storage object metadata remains after cleanup.")
    if any(item.get("name") == f"storage-blocked-{nonce}.png" for item in blocked_objects):
        fail("CRITICAL: blocked temporary Storage object metadata remains after cleanup.")

    final_rows = table_rows(
        owner, "profile_photos", "id,path,is_public,position",
        profile_id=OWNER_PROFILE_ID,
    )
    if {int(row["id"]) for row in final_rows} != EXPECTED_EXISTING_PHOTO_IDS:
        fail("CRITICAL: the three pre-existing profile photos changed unexpectedly.")
    print("PASS: temporary metadata, Storage object, and block were cleaned up.")
    print("PASS: original photo metadata IDs 43, 44, and 45 remain unchanged.")
    print("ALL PROFILE PHOTO AND STORAGE RLS TESTS PASSED.")
    print("No existing photo bytes, profile values, or account states were changed.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nCancelled.")
        sys.exit(130)
    except Exception as error:
        print(f"FAIL: {type(error).__name__}: {error}", file=sys.stderr)
        sys.exit(1)
