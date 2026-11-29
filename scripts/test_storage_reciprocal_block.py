"""
End-to-end test for reciprocal Storage photo blocking.

This creates two short-lived test accounts in the configured Supabase project,
uploads one public test photo for each account, and exercises authenticated
Storage downloads through the real Storage API. All temporary data is removed
in a finally block.

Required environment variables:
  SUPABASE_URL
  SUPABASE_PUBLISHABLE_KEY
  SUPABASE_SERVICE_ROLE_KEY
  SUPABASE_INVITE_CODE       (required by the project's Auth trigger)
  CONFIRM_PRODUCTION_TESTS=YES

Run:
  python scripts/test_storage_reciprocal_block.py
"""

from __future__ import annotations

import io
import os
import secrets
import sys
import uuid
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from PIL import Image
from supabase import create_client


EXPECTED_PROJECT_URL = "https://jgxkfuwucshbvfbexrtl.supabase.co"
BUCKET = "photos"


def required_env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise RuntimeError(f"Missing required environment variable: {name}")
    return value


def make_test_jpeg() -> bytes:
    image = Image.new("RGB", (24, 24), (80, 140, 200))
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=85)
    return buffer.getvalue()


def create_test_user(admin, public_key: str, email: str, password: str, invite_code: str, users: list[str]):
    metadata = {"invite_code": invite_code}
    response = admin.auth.admin.create_user(
        {
            "email": email,
            "password": password,
            "email_confirm": True,
            "user_metadata": metadata,
        }
    )
    user = response.user
    if user is None or not user.id:
        raise RuntimeError(f"Supabase did not return the created user for {email}")

    # Register immediately so cleanup still knows about the account if sign-in fails.
    users.append(user.id)
    client = create_client(EXPECTED_PROJECT_URL, public_key)
    signed_in = client.auth.sign_in_with_password(
        {"email": email, "password": password}
    )
    if signed_in.user is None or signed_in.user.id != user.id:
        raise RuntimeError(f"Could not authenticate temporary test user {email}")
    return user, client


def create_profile(client, label: str) -> int:
    response = (
        client.table("people")
        .insert(
            {
                "data": {"Name": label},
                "visibility": {"basics.display_name": "public"},
            }
        )
        .select("id")
        .execute()
    )
    rows = response.data or []
    if len(rows) != 1:
        raise RuntimeError(f"Could not create the temporary {label} profile")
    return int(rows[0]["id"])


def upload_public_photo(client, user_id: str, profile_id: int, payload: bytes, storage_paths: list[str]):
    path = f"{user_id}/reciprocal-block-test-{uuid.uuid4().hex}.jpg"
    # Track the path before upload: the server may store it even if the client times out.
    storage_paths.append(path)
    client.storage.from_(BUCKET).upload(
        path,
        payload,
        {"content-type": "image/jpeg"},
    )

    # Follow the real app flow: users insert photos as private, then publish
    # their own photo through the authenticated UPDATE policy. Do not grant
    # service_role extra table privileges just for this test.
    inserted = (
        client.table("profile_photos")
        .insert(
            {
                "profile_id": profile_id,
                "path": path,
                "is_public": False,
                "position": 0,
            }
        )
        .select("id")
        .execute()
    )
    rows = inserted.data or []
    if len(rows) != 1:
        raise RuntimeError("Could not register the temporary private photo")

    updated = (
        client.table("profile_photos")
        .update({"is_public": True})
        .eq("id", rows[0]["id"])
        .eq("profile_id", profile_id)
        .select("id, is_public")
        .execute()
    )
    if not updated.data or updated.data[0].get("is_public") is not True:
        raise RuntimeError("Could not publish the temporary photo as its owner")
    return path


def authenticated_storage_get(client, path: str, expected_user_id: str):
    # Send the access token explicitly. This avoids relying on whether the
    # installed supabase-py version refreshed Storage's Authorization header
    # after sign_in_with_password().
    session_response = client.auth.get_session()
    session = session_response if hasattr(session_response, "access_token") else getattr(session_response, "session", None)
    if session is None:
        session = getattr(getattr(session_response, "data", None), "session", None)
    if session is None or not getattr(session, "access_token", None):
        raise RuntimeError("Authenticated test client has no active access token")

    user_response = client.auth.get_user()
    authenticated_user = getattr(user_response, "user", None)
    if authenticated_user is None:
        authenticated_user = getattr(getattr(user_response, "data", None), "user", None)
    if authenticated_user is None or authenticated_user.id != expected_user_id:
        actual = getattr(authenticated_user, "id", None)
        raise RuntimeError(
            f"Test client identity mismatch: expected {expected_user_id}, got {actual}"
        )

    # Use the authenticated endpoint for private buckets. A unique cacheNonce
    # forces a fresh origin authorization check; otherwise Storage/CDN may
    # continue serving a previously authorized response for this JWT until it
    # expires, even after the block row changes.
    cache_nonce = uuid.uuid4().hex
    url = (
        f"{EXPECTED_PROJECT_URL}/storage/v1/object/authenticated/"
        f"{BUCKET}/{path}?cacheNonce={cache_nonce}"
    )
    request = Request(
        url,
        headers={
            "apikey": required_env("SUPABASE_PUBLISHABLE_KEY"),
            "Authorization": f"Bearer {session.access_token}",
        },
        method="GET",
    )
    try:
        with urlopen(request, timeout=30) as response:
            return response.status, response.read()
    except HTTPError as exc:
        return exc.code, exc.read()
    except URLError as exc:
        raise RuntimeError(f"Storage HTTP request failed: {exc.reason}") from exc


def assert_download_allowed(client, user_id: str, path: str, expected: bytes, description: str):
    status, downloaded = authenticated_storage_get(client, path, user_id)
    if status != 200:
        raise AssertionError(f"{description}: expected HTTP 200, received HTTP {status}: {downloaded[:300]!r}")
    if downloaded != expected:
        raise AssertionError(f"{description}: downloaded content did not match")
    print(f"PASS: {description} (HTTP 200; authenticated user verified)")


def assert_download_denied(client, user_id: str, path: str, description: str):
    status, body = authenticated_storage_get(client, path, user_id)
    if status not in {400, 401, 403, 404}:
        raise AssertionError(
            f"{description}: expected authorization/not-found response, "
            f"received HTTP {status}: {body[:300]!r}"
        )
    print(f"PASS: {description} (Storage rejected request with HTTP {status})")


def add_block(client, blocker_id: int, blocked_id: int):
    response = (
        client.table("blocks")
        .insert({"blocker_id": blocker_id, "blocked_id": blocked_id})
        .select("blocker_id, blocked_id")
        .execute()
    )
    rows = response.data or []
    if len(rows) != 1:
        raise RuntimeError("The authenticated user did not create the expected block row")


def remove_block(client, blocker_id: int, blocked_id: int):
    client.table("blocks").delete().eq("blocker_id", blocker_id).eq(
        "blocked_id", blocked_id
    ).execute()


def assert_photo_visibility_rpc(client, path: str, expected: bool, description: str):
    response = client.rpc(
        "can_view_profile_photo", {"object_name": path}
    ).execute()
    actual = response.data
    if actual is not expected:
        raise AssertionError(
            f"{description}: can_view_profile_photo returned {actual!r}, "
            f"expected {expected!r}"
        )
    print(f"PASS: {description} (RPC returned {actual})")


def main() -> int:
    project_url = required_env("SUPABASE_URL").rstrip("/")
    public_key = required_env("SUPABASE_PUBLISHABLE_KEY")
    service_key = required_env("SUPABASE_SERVICE_ROLE_KEY")
    invite_code = required_env("SUPABASE_INVITE_CODE")

    if project_url != EXPECTED_PROJECT_URL:
        raise RuntimeError(
            "Safety stop: SUPABASE_URL must point exactly to the Incluna project "
            f"{EXPECTED_PROJECT_URL}; received {project_url}"
        )
    if not public_key.startswith("sb_publishable_"):
        raise RuntimeError(
            "SUPABASE_PUBLISHABLE_KEY must be a publishable key (sb_publishable_...)."
        )
    if service_key == public_key or not service_key:
        raise RuntimeError("A separate SUPABASE_SERVICE_ROLE_KEY is required.")
    if required_env("CONFIRM_PRODUCTION_TESTS") != "YES":
        raise RuntimeError(
            "Safety stop: set CONFIRM_PRODUCTION_TESTS=YES to create temporary "
            "test accounts in the production project."
        )

    admin = create_client(project_url, service_key)
    suffix = uuid.uuid4().hex[:12]
    password = secrets.token_urlsafe(24)
    email_a = f"incluna-storage-a-{suffix}@example.com"
    email_b = f"incluna-storage-b-{suffix}@example.com"

    users = []
    profile_ids: list[int] = []
    storage_paths: list[str] = []
    block_pairs: list[tuple[object, int, int]] = []

    try:
        user_a, client_a = create_test_user(
            admin, public_key, email_a, password, invite_code, users
        )
        user_b, client_b = create_test_user(
            admin, public_key, email_b, password, invite_code, users
        )

        profile_a = create_profile(client_a, "Storage Test A")
        profile_ids.append(profile_a)
        profile_b = create_profile(client_b, "Storage Test B")
        profile_ids.append(profile_b)

        photo_a = make_test_jpeg()
        photo_b = make_test_jpeg()
        path_a = upload_public_photo(
            client_a, user_a.id, profile_a, photo_a, storage_paths
        )
        path_b = upload_public_photo(
            client_b, user_b.id, profile_b, photo_b, storage_paths
        )

        print("\n1. Confirming public photos are readable before blocking")
        assert_download_allowed(client_b, user_b.id, path_a, photo_a, "B can read A's public photo")
        assert_download_allowed(client_a, user_a.id, path_b, photo_b, "A can read B's public photo")

        print("\n2. A blocks B; both directions must lose access")
        add_block(client_a, profile_a, profile_b)
        block_pairs.append((client_a, profile_a, profile_b))
        assert_photo_visibility_rpc(
            client_b, path_a, False,
            "B's visibility check for A's photo is denied after A blocks B",
        )
        assert_photo_visibility_rpc(
            client_a, path_b, False,
            "A's visibility check for B's photo is denied after A blocks B",
        )
        assert_download_denied(
            client_b, user_b.id, path_a, "B cannot read A's photo after A blocks B"
        )
        assert_download_denied(
            client_a, user_a.id, path_b, "A cannot read B's photo after A blocks B"
        )

        remove_block(client_a, profile_a, profile_b)
        block_pairs.remove((client_a, profile_a, profile_b))

        print("\n3. B blocks A; both directions must lose access")
        add_block(client_b, profile_b, profile_a)
        block_pairs.append((client_b, profile_b, profile_a))
        assert_photo_visibility_rpc(
            client_a, path_b, False,
            "A's visibility check for B's photo is denied after B blocks A",
        )
        assert_photo_visibility_rpc(
            client_b, path_a, False,
            "B's visibility check for A's photo is denied after B blocks A",
        )
        assert_download_denied(
            client_a, user_a.id, path_b, "A cannot read B's photo after B blocks A"
        )
        assert_download_denied(
            client_b, user_b.id, path_a, "B cannot read A's photo after B blocks A"
        )

        print("\nSUCCESS: authenticated Storage API enforced reciprocal blocking.")
        return 0

    finally:
        # Best-effort cleanup; continue even if one cleanup operation fails.
        for blocker_client, blocker_id, blocked_id in block_pairs:
            try:
                remove_block(blocker_client, blocker_id, blocked_id)
            except Exception as exc:
                print(f"WARNING: could not clean test block: {exc}", file=sys.stderr)

        if storage_paths:
            try:
                admin.storage.from_(BUCKET).remove(storage_paths)
            except Exception as exc:
                print(
                    f"WARNING: could not clean test Storage objects {storage_paths}: {exc}",
                    file=sys.stderr,
                )

        if users:
            try:
                admin.table("people").delete().in_("user_id", users).execute()
            except Exception as exc:
                print(
                    f"WARNING: could not clean profiles for temporary users {users}: {exc}",
                    file=sys.stderr,
                )

        if profile_ids:
            try:
                admin.table("people").delete().in_("id", profile_ids).execute()
            except Exception as exc:
                print(
                    f"WARNING: could not clean test profile IDs {profile_ids}: {exc}",
                    file=sys.stderr,
                )

        for user_id in reversed(users):
            try:
                admin.auth.admin.delete_user(user_id)
            except Exception as exc:
                print(
                    f"WARNING: could not delete temporary Auth user {user_id}: {exc}",
                    file=sys.stderr,
                )


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"TEST FAILED: {type(exc).__name__}: {exc}", file=sys.stderr)
        raise
