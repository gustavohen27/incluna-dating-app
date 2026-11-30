#!/usr/bin/env python3
"""Real authenticated HTTP test for the Incluna photo-consent lifecycle.

Pinned fixtures:
- owner: disposable profile 90 (must have zero photo rows and no active photo consent)
- visitor: disposable profile 89 (existing photos are never modified)

The test uses the user's local password prompts and a publishable key only.
It creates two tiny synthetic PNG objects, exercises consent/upload/publication/
revocation through the Supabase HTTP APIs, then removes only its own rows/objects.
The append-only consent ledger intentionally retains the grant and revoke events.

Run from the repository root:
    python scripts/test_photo_consent_lifecycle_http.py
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
OWNER_EMAIL = "capislocooficial@gmail.com"
OWNER_USER_ID = "e49bb209-43a3-4dba-9457-bd0f579f1e3c"
OWNER_PROFILE_ID = 90
VISITOR_EMAIL = "teste7@gmail.com"
VISITOR_USER_ID = "db7d3a1d-2961-4828-a925-846de0936a6a"
VISITOR_PROFILE_ID = 89
PHOTO_CONSENT_VERSION = "2026-11-photo-1"
BUCKET = "photos"

PNG_BYTES = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000b49444154789c6360000200000500017a5eab3f0000000049454e44ae426082"
)


def fail(message):
    raise RuntimeError(message)


def login(email, expected_user_id, password, key):
    client = create_client(PROJECT_URL, key)
    auth = client.auth.sign_in_with_password({"email": email, "password": password})
    user = getattr(auth, "user", None)
    session = getattr(auth, "session", None)
    if (
        user is None
        or str(getattr(user, "id", "")) != expected_user_id
        or str(getattr(user, "email", "")).lower() != email
        or session is None
        or not getattr(session, "access_token", None)
    ):
        fail(f"Authenticated identity did not match the expected disposable account {email}.")
    return client


def rows(client, table, columns, **filters):
    query = client.table(table).select(columns)
    for key, value in filters.items():
        query = query.eq(key, value)
    return query.execute().data or []


def consent_status(client):
    return client.rpc("has_active_photo_consent").execute().data is True


def record_photo_consent(client, granted):
    result = client.rpc(
        "record_profile_consent",
        {
            "p_consent_type": "photos",
            "p_granted": granted,
            "p_version": PHOTO_CONSENT_VERSION if granted else None,
        },
    ).execute()
    return result.data


def expect_download_denied(client, path, label):
    try:
        data = client.storage.from_(BUCKET).download(path)
    except Exception:
        print(f"PASS: {label}.")
        return
    fail(
        f"CRITICAL: {label} but Storage returned "
        f"{len(data) if data is not None else 0} bytes."
    )


def main():
    url = input(f"Supabase project URL [{PROJECT_URL}]: ").strip() or PROJECT_URL
    if url.rstrip("/") != PROJECT_URL:
        fail("Safety stop: this test is pinned to the Incluna production project.")

    key = getpass.getpass("Supabase publishable key (hidden): ").strip()
    if not key.startswith("sb_publishable_"):
        fail("Use the publishable key only; never use a secret/service_role key.")

    owner_password = getpass.getpass(f"Password for disposable owner {OWNER_EMAIL} (hidden): ")
    visitor_password = getpass.getpass(f"Password for disposable visitor {VISITOR_EMAIL} (hidden): ")
    if not owner_password or not visitor_password:
        fail("Both disposable-account passwords are required.")

    owner = login(OWNER_EMAIL, OWNER_USER_ID, owner_password, key)
    visitor = login(VISITOR_EMAIL, VISITOR_USER_ID, visitor_password, key)

    owner_profile = rows(
        owner, "people", "id,user_id", id=OWNER_PROFILE_ID, user_id=OWNER_USER_ID
    )
    visitor_profile = rows(
        visitor, "people", "id,user_id", id=VISITOR_PROFILE_ID, user_id=VISITOR_USER_ID
    )
    if len(owner_profile) != 1 or len(visitor_profile) != 1:
        fail("A disposable profile is missing or no longer belongs to its expected account.")

    baseline_photos = rows(
        owner, "profile_photos", "id,path,is_public", profile_id=OWNER_PROFILE_ID
    )
    if baseline_photos:
        fail(
            "Safety stop: profile 90 is not empty of photos. "
            "No existing photo metadata or objects were changed."
        )
    if consent_status(owner):
        fail(
            "Safety stop: profile 90 already has active photo consent. "
            "This test requires a known no-consent baseline."
        )

    # Do not reuse a visitor/owner pair with an existing block relationship.
    def ids(values):
        result = set()
        for value in values or []:
            item = next(iter(value.values())) if isinstance(value, dict) else value
            try:
                result.add(int(item))
            except (TypeError, ValueError):
                continue
        return result

    if VISITOR_PROFILE_ID in ids(visitor.rpc("hidden_ids").execute().data):
        fail("Safety stop: visitor already has a block relationship with owner.")
    if OWNER_PROFILE_ID in ids(owner.rpc("hidden_ids").execute().data):
        fail("Safety stop: owner already has a block relationship with visitor.")

    nonce = uuid.uuid4().hex
    denied_path = f"{OWNER_USER_ID}/photo-consent-denied-{nonce}.png"
    public_path = f"{OWNER_USER_ID}/photo-consent-public-{nonce}.png"
    revoke_path = f"{OWNER_USER_ID}/photo-consent-revoked-{nonce}.png"
    uploaded_paths = []
    metadata_ids = []
    consent_granted = False
    cleanup_errors = []

    try:
        # Storage must reject upload before the user has granted photo consent.
        denied_upload_succeeded = False
        try:
            owner.storage.from_(BUCKET).upload(
                denied_path, PNG_BYTES,
                file_options={"content-type": "image/png", "upsert": "false"},
            )
            denied_upload_succeeded = True
            uploaded_paths.append(denied_path)
        except Exception:
            pass
        if denied_upload_succeeded:
            fail("CRITICAL: Storage accepted an upload without active photo consent.")
        print("PASS: upload without photo consent is denied.")

        grant_result = record_photo_consent(owner, True)
        consent_granted = True
        if not consent_status(owner):
            fail(f"Photo-consent grant RPC did not activate consent (result={grant_result!r}).")
        print("PASS: authenticated owner can grant photo consent through the RPC.")

        for path in (public_path, revoke_path):
            owner.storage.from_(BUCKET).upload(
                path, PNG_BYTES,
                file_options={"content-type": "image/png", "upsert": "false"},
            )
            uploaded_paths.append(path)
        print("PASS: owner can upload synthetic photos after granting consent.")

        inserted = (
            owner.table("profile_photos")
            .insert([
                {
                    "profile_id": OWNER_PROFILE_ID,
                    "path": public_path,
                    "is_public": False,
                    "position": 1,
                },
                {
                    "profile_id": OWNER_PROFILE_ID,
                    "path": revoke_path,
                    "is_public": False,
                    "position": 2,
                },
            ])
            .select("id,path,is_public")
            .execute().data or []
        )
        if len(inserted) != 2 or any(row.get("is_public") is not False for row in inserted):
            fail("Could not register both synthetic photos as private.")
        metadata_ids.extend(int(row["id"]) for row in inserted)
        print("PASS: uploaded photos are registered as private by default.")

        for path in (public_path, revoke_path):
            if owner.storage.from_(BUCKET).download(path) != PNG_BYTES:
                fail("Owner could not download their own private synthetic photo.")
        expect_download_denied(visitor, public_path, "private photo is hidden from another account")
        print("PASS: owner retains access to their private photos.")

        published = (
            owner.table("profile_photos")
            .update({"is_public": True})
            .in_("id", metadata_ids)
            .select("id,is_public")
            .execute().data or []
        )
        if len(published) != 2 or any(row.get("is_public") is not True for row in published):
            fail("Owner could not publish both synthetic photos while consent was active.")
        print("PASS: owner can publish photos while photo consent is active.")

        if visitor.storage.from_(BUCKET).download(public_path) != PNG_BYTES:
            fail("Visitor could not download the published synthetic photo.")
        allowed = visitor.rpc(
            "can_view_profile_photo", {"object_name": public_path}
        ).execute().data
        if allowed is not True:
            fail("can_view_profile_photo did not authorize the published photo.")
        print("PASS: another active account can download a published photo.")

        # Discovery is conditional on the owner's profile being eligible for
        # discovery. Capture the positive baseline so the post-revocation check
        # is meaningful rather than treating an already-hidden profile as proof.
        discovered_before = visitor.rpc("discover_profile_photos").execute().data or []
        discovery_was_showing_photo = any(
            row.get("photo_path") in (public_path, revoke_path)
            for row in discovered_before if isinstance(row, dict)
        )
        if discovery_was_showing_photo:
            print("PASS: eligible public photo path appears in profile-photo discovery.")
        else:
            print("INFO: profile 90 is not currently exposed by discovery; discovery-specific assertion will be skipped.")

        # This second path has been published but has never been downloaded by
        # the visitor, so it is a fresh uncached request after revocation.
        revoke_result = record_photo_consent(owner, False)
        consent_granted = False
        if consent_status(owner):
            fail(f"Photo-consent revocation did not take effect (result={revoke_result!r}).")
        print("PASS: authenticated owner can revoke photo consent through the RPC.")

        current = rows(
            owner, "profile_photos", "id,path,is_public",
            profile_id=OWNER_PROFILE_ID,
        )
        test_rows = [row for row in current if row.get("path") in (public_path, revoke_path)]
        if len(test_rows) != 2 or any(row.get("is_public") is not False for row in test_rows):
            fail("Revocation did not make every test photo private.")
        print("PASS: revocation automatically makes every existing photo private.")

        for path in (public_path, revoke_path):
            allowed = visitor.rpc(
                "can_view_profile_photo", {"object_name": path}
            ).execute().data
            if allowed is not False:
                fail("Photo authorization helper still allows a visitor after consent revocation.")
        print("PASS: photo authorization helper rejects visitor access after revocation.")

        expect_download_denied(
            visitor, revoke_path,
            "revoked photo is denied on a fresh, previously unread Storage path",
        )
        if owner.storage.from_(BUCKET).download(public_path) != PNG_BYTES:
            fail("Owner lost access to their own photo after consent revocation.")
        print("PASS: owner retains access to their own private photos after revocation.")

        # RLS must prevent re-publication until the user grants consent again.
        try:
            republish = (
                owner.table("profile_photos")
                .update({"is_public": True})
                .eq("path", public_path)
                .select("id,is_public")
                .execute().data or []
            )
        except Exception as error:
            # PostgREST may surface an RLS rejection as SQLSTATE 42501 instead
            # of returning an empty result set. That is the expected outcome.
            if getattr(error, "code", None) != "42501":
                raise
            republish = []
        if republish:
            fail("CRITICAL: RLS allowed photo publication after consent was revoked.")
        print("PASS: RLS blocks re-publication while photo consent is revoked.")

        if discovery_was_showing_photo:
            discovered_after = visitor.rpc("discover_profile_photos").execute().data or []
            if any(
                row.get("photo_path") in (public_path, revoke_path)
                for row in discovered_after if isinstance(row, dict)
            ):
                fail("CRITICAL: discovery exposed a photo path after consent revocation.")
            print("PASS: discovery stops exposing photo paths after consent revocation.")

    finally:
        # Revoke first: it is safe because the preflight required zero existing
        # photos for this owner profile. Then remove only this test's rows/files.
        if consent_granted:
            try:
                record_photo_consent(owner, False)
                if consent_status(owner):
                    raise RuntimeError("Photo consent remained active after cleanup revocation.")
            except Exception as error:
                cleanup_errors.append(f"photo-consent revocation failed: {type(error).__name__}")

        for metadata_id in metadata_ids:
            try:
                owner.table("profile_photos").delete().eq("id", metadata_id).execute()
            except Exception as error:
                cleanup_errors.append(f"metadata cleanup failed for row {metadata_id}: {type(error).__name__}")

        if uploaded_paths:
            try:
                owner.storage.from_(BUCKET).remove(uploaded_paths)
            except Exception as error:
                cleanup_errors.append(f"Storage cleanup failed: {type(error).__name__}")

    if cleanup_errors:
        fail("CRITICAL: cleanup needs attention: " + "; ".join(cleanup_errors))

    leftovers = rows(
        owner, "profile_photos", "id,path",
        profile_id=OWNER_PROFILE_ID,
    )
    if any(row.get("path") in (denied_path, public_path, revoke_path) for row in leftovers):
        fail("CRITICAL: temporary photo metadata remains after cleanup.")

    for path in (denied_path, public_path, revoke_path):
        folder = owner.storage.from_(BUCKET).list(
            OWNER_USER_ID, {"search": path.rsplit("/", 1)[-1]}
        )
        if any(item.get("name") == path.rsplit("/", 1)[-1] for item in folder):
            fail("CRITICAL: temporary Storage object remains after cleanup.")

    if consent_status(owner):
        fail("CRITICAL: photo consent is still active after test cleanup.")
    if rows(owner, "profile_photos", "id,path,is_public", profile_id=OWNER_PROFILE_ID):
        fail("CRITICAL: owner profile unexpectedly has photo metadata after cleanup.")

    print("PASS: all temporary photo metadata and Storage objects were removed.")
    print("PASS: owner photo consent is revoked at the end of the test.")
    print("PASS: visitor profile 89 and its existing photos were not modified.")
    print("NOTE: the append-only consent ledger retains the test grant/revocation events.")
    print("ALL PHOTO-CONSENT HTTP LIFECYCLE TESTS PASSED.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nCancelled.")
        sys.exit(130)
    except Exception as error:
        print(f"FAIL: {type(error).__name__}: {error}", file=sys.stderr)
        sys.exit(1)
