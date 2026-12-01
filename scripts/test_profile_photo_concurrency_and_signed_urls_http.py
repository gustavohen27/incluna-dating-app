#!/usr/bin/env python3
"""Real HTTP integration tests for photo concurrency and signed-URL lifecycle.

Pinned fixture: disposable account capislocooficial@gmail.com / profile 90.
The script aborts unless the account is active and starts with zero photo rows
and zero Storage objects. It uses only a publishable key and the user's local
password prompt. All synthetic objects/rows are removed in finally, and the
previous photo-consent state is restored.

Run from repository root:
    python scripts/test_profile_photo_concurrency_and_signed_urls_http.py
"""
import concurrent.futures
import getpass
import json
import sys
import time
import traceback
import urllib.error
import urllib.request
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
BUCKET = "photos"
MAX_PHOTOS = 6
PNG_BYTES = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000b49444154789c6360000200000500017a5eab3f0000000049454e44ae426082"
)


def fail(message):
    raise RuntimeError(message)


def request(method, url, key, token, body=None, content_type=None):
    headers = {"apikey": key, "Authorization": f"Bearer {token}"}
    data = body
    if content_type:
        headers["Content-Type"] = content_type
    if method == "POST" and content_type == "image/png":
        headers["x-upsert"] = "false"
        headers["cache-control"] = "0"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=45) as response:
            return response.status, response.read(), dict(response.headers.items())
    except urllib.error.HTTPError as error:
        return error.code, error.read(), dict(error.headers.items())


def upload_one(args):
    key, token, path = args
    return path, request(
        "POST", f"{PROJECT_URL}/storage/v1/object/{BUCKET}/{path}",
        key, token, PNG_BYTES, "image/png"
    )


def insert_metadata(args):
    key, token, profile_id, path, position = args
    payload = json.dumps({
        "profile_id": profile_id,
        "path": path,
        "is_public": False,
        "position": position,
    }).encode()
    return path, request(
        "POST", f"{PROJECT_URL}/rest/v1/profile_photos?select=id,path",
        key, token, payload, "application/json"
    )


def get_url(url):
    try:
        with urllib.request.urlopen(url, timeout=30) as response:
            return response.status, response.read(), dict(response.headers.items())
    except urllib.error.HTTPError as error:
        return error.code, error.read(), dict(error.headers.items())


def signed_url(client, path, seconds):
    result = client.storage.from_(BUCKET).create_signed_url(path, seconds)
    data = result if isinstance(result, dict) else (getattr(result, "data", None) or {})
    url = data.get("signedURL") or data.get("signedUrl")
    if not url:
        fail(f"Supabase did not return a signed URL: {data!r}")
    if url.startswith("/"):
        url = PROJECT_URL + url
    return url


def main():
    url = input(f"Supabase project URL [{PROJECT_URL}]: ").strip() or PROJECT_URL
    if url.rstrip("/") != PROJECT_URL:
        fail("Safety stop: this script is pinned to the Incluna production project.")
    key = getpass.getpass("Supabase publishable key (hidden): ").strip()
    if not key.startswith("sb_publishable_"):
        fail("Use a publishable key only; never use service_role/secret keys.")
    password = getpass.getpass(f"Password for disposable account {OWNER_EMAIL} (hidden): ")
    if not password:
        fail("Password is required.")

    client = create_client(PROJECT_URL, key)
    auth = client.auth.sign_in_with_password({"email": OWNER_EMAIL, "password": password})
    user = getattr(auth, "user", None)
    session = getattr(auth, "session", None)
    token = getattr(session, "access_token", None) if session else None
    if (
        user is None
        or str(getattr(user, "id", "")) != OWNER_USER_ID
        or str(getattr(user, "email", "")).lower() != OWNER_EMAIL
        or not token
    ):
        fail("Authenticated identity did not match the pinned disposable account.")

    profiles = (
        client.table("people").select("id,user_id")
        .eq("id", OWNER_PROFILE_ID).eq("user_id", OWNER_USER_ID).execute().data or []
    )
    if len(profiles) != 1:
        fail("Pinned disposable profile 90 is missing or no longer belongs to this account.")
    baseline = (
        client.table("profile_photos").select("id,path")
        .eq("profile_id", OWNER_PROFILE_ID).execute().data or []
    )
    objects = client.storage.from_(BUCKET).list(OWNER_USER_ID, {"limit": 100})
    image_objects = [
        item for item in (objects or [])
        if item.get("name") and not item["name"].endswith(".emptyFolderPlaceholder")
    ]
    if baseline or image_objects:
        fail("Safety stop: profile 90 must have zero photo rows and zero Storage objects.")

    consent_result = client.rpc("has_active_photo_consent").execute()
    previous_consent = consent_result.data is True
    nonce = uuid.uuid4().hex
    concurrent_paths = [f"{OWNER_USER_ID}/limit-{nonce}-{i}.png" for i in range(8)]
    lifecycle_path = f"{OWNER_USER_ID}/signed-url-{nonce}.png"
    created_paths = []
    metadata_paths = []
    consent_changed = False
    cleanup_errors = []

    try:
        if not previous_consent:
            grant_result = client.rpc("record_profile_consent", {
                "p_consent_type": "photos",
                "p_granted": True,
                "p_version": "2026-11-photo-1",
            }).execute()
            consent_changed = True
            active_after_grant = client.rpc("has_active_photo_consent").execute().data is True
            if not active_after_grant:
                fail(f"Photo consent grant did not become active: {grant_result.data!r}")

        print("PHASE 1 — eight simultaneous Storage uploads against a six-photo limit")
        created_paths.extend(concurrent_paths)
        with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
            upload_results = list(pool.map(
                upload_one, [(key, token, path) for path in concurrent_paths]
            ))
        accepted = [path for path, result in upload_results if 200 <= result[1][0] < 300]
        rejected = [(path, result[1][0]) for path, result in upload_results if not 200 <= result[1][0] < 300]
        if len(accepted) != MAX_PHOTOS or len(rejected) != 2:
            def response_text(body):
                if isinstance(body, bytes):
                    return body.decode("utf-8", errors="replace")[:1200]
                return repr(body)[:1200]

            details = [
                {"path": path.rsplit("/", 1)[-1], "http_status": result[0],
                 "response": response_text(result[1])}
                for path, result in upload_results
            ]
            active_now = client.rpc("has_active_photo_consent").execute().data is True
            fail(f"Expected 6 accepted and 2 rejected; got {len(accepted)} accepted, {len(rejected)} rejected. Active consent: {active_now}. HTTP details: {details!r}")
        print("PASS: exactly six of eight concurrent Storage uploads were accepted.")

        print("PHASE 2 — six simultaneous metadata inserts and a seventh rejection")
        metadata_paths.extend(accepted)
        with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
            metadata_results = list(pool.map(
                insert_metadata,
                [(key, token, OWNER_PROFILE_ID, path, index) for index, path in enumerate(accepted)]
            ))
        inserted = []
        for path, result in metadata_results:
            if 200 <= result[1][0] < 300:
                inserted.append(path)
            else:
                fail(f"Metadata insert unexpectedly failed for a successful Storage upload (HTTP {result[1][0]}).")
        if len(inserted) != MAX_PHOTOS:
            fail("Not all six metadata rows were persisted.")

        seventh_path = f"{OWNER_USER_ID}/metadata-limit-{nonce}.png"
        seventh_payload = json.dumps({
            "profile_id": OWNER_PROFILE_ID,
            "path": seventh_path,
            "is_public": False,
            "position": 6,
        }).encode()
        seventh_status, _, _ = request(
            "POST", f"{PROJECT_URL}/rest/v1/profile_photos?select=id",
            key, token, seventh_payload, "application/json"
        )
        if 200 <= seventh_status < 300:
            fail("CRITICAL: the seventh metadata row was accepted.")
        print("PASS: the seventh metadata insert was rejected by the backend.")

        # Remove this phase's fixtures before the signed-URL test.
        client.table("profile_photos").delete().eq("profile_id", OWNER_PROFILE_ID).in_("path", inserted).execute()
        metadata_paths.clear()
        client.storage.from_(BUCKET).remove(concurrent_paths)
        created_paths.clear()
        print("PASS: concurrency fixtures were removed.")

        print("PHASE 3 — signed URL, privacy change, expiry and object deletion")
        client.storage.from_(BUCKET).upload(
            lifecycle_path, PNG_BYTES,
            file_options={"content-type": "image/png", "cache-control": "0", "upsert": "false"},
        )
        created_paths.append(lifecycle_path)
        metadata_paths.append(lifecycle_path)
        row = (
            client.table("profile_photos").insert({
                "profile_id": OWNER_PROFILE_ID,
                "path": lifecycle_path,
                "is_public": False,
                "position": 0,
            }).select("id").single().execute().data
        )
        photo_id = row["id"]
        client.table("profile_photos").update({"is_public": True}).eq("id", photo_id).execute()

        url_before_privacy_change = signed_url(client, lifecycle_path, 300)
        status, body, headers = get_url(url_before_privacy_change)
        if status != 200 or body != PNG_BYTES:
            fail(f"Fresh signed URL did not return the test image (HTTP {status}).")
        print("PASS: signed URL serves the published synthetic image.")
        cache_header = headers.get("Cache-Control") or headers.get("cache-control") or "(not returned)"
        print(f"INFO: signed URL Cache-Control: {cache_header}")

        client.table("profile_photos").update({"is_public": False}).eq("id", photo_id).execute()
        status_after_private, _, _ = get_url(url_before_privacy_change)
        if status_after_private != 200:
            fail(f"Previously issued signed URL did not behave as expected after privacy change (HTTP {status_after_private}).")
        print("PASS: previously issued signed URL remains usable after making the photo private; this is an expected bearer-URL limitation.")

        short_url = signed_url(client, lifecycle_path, 5)
        time.sleep(8)
        expired_status, _, _ = get_url(short_url)
        if 200 <= expired_status < 300:
            fail("An expired signed URL still returned the image. Inspect cache headers/CDN behavior.")
        print(f"PASS: short-lived signed URL was rejected after expiry (HTTP {expired_status}).")

        client.table("profile_photos").delete().eq("id", photo_id).execute()
        metadata_paths.clear()
        client.storage.from_(BUCKET).remove([lifecycle_path])
        created_paths.clear()
        print("INFO: object deleted; waiting 70 seconds for CDN invalidation propagation.")
        time.sleep(70)
        deleted_status, _, deleted_headers = get_url(url_before_privacy_change)
        if 200 <= deleted_status < 300:
            fail("Previously issued signed URL still returned bytes 70 seconds after object deletion.")
        print(f"PASS: deleted object was no longer served by its old signed URL (HTTP {deleted_status}).")
        print("INFO: deletion response cache headers: " + str({
            name: deleted_headers.get(name) for name in ("Cache-Control", "Age", "CF-Cache-Status", "X-Cache")
            if deleted_headers.get(name) is not None
        }))

    finally:
        if metadata_paths:
            try:
                client.table("profile_photos").delete().eq("profile_id", OWNER_PROFILE_ID).in_("path", metadata_paths).execute()
            except Exception as error:
                cleanup_errors.append(f"metadata cleanup failed: {error}")
        if created_paths:
            try:
                client.storage.from_(BUCKET).remove(created_paths)
            except Exception as error:
                cleanup_errors.append(f"Storage cleanup failed: {error}")
        if consent_changed:
            try:
                client.rpc("record_profile_consent", {
                    "p_consent_type": "photos",
                    "p_granted": False,
                    "p_version": None,
                }).execute()
            except Exception as error:
                cleanup_errors.append(f"consent restoration failed: {error}")

    if cleanup_errors:
        fail("CRITICAL: cleanup needs attention: " + "; ".join(cleanup_errors))

    remaining_rows = (
        client.table("profile_photos").select("id")
        .eq("profile_id", OWNER_PROFILE_ID).execute().data or []
    )
    remaining_objects = client.storage.from_(BUCKET).list(OWNER_USER_ID, {"limit": 100})
    remaining_images = [
        item for item in (remaining_objects or [])
        if item.get("name") and not item["name"].endswith(".emptyFolderPlaceholder")
    ]
    if remaining_rows or remaining_images:
        fail("CRITICAL: test fixtures remain after cleanup; inspect profile 90 before retrying.")
    final_consent = client.rpc("has_active_photo_consent").execute().data is True
    if final_consent != previous_consent:
        fail("CRITICAL: the account's original photo-consent state was not restored.")

    print("PASS: all synthetic rows and objects were removed.")
    print("PASS: the original photo-consent state was restored.")
    print("ALL PHOTO CONCURRENCY AND SIGNED-URL TESTS PASSED.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nCancelled. The finally block attempted cleanup.")
        sys.exit(130)
    except Exception as error:
        print(f"FAIL: {type(error).__name__}: {error}", file=sys.stderr)
        traceback.print_exc()
        sys.exit(1)
