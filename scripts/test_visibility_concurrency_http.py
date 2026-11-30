#!/usr/bin/env python3
"""Exercise concurrent visibility updates using a real authenticated HTTP session.

The test changes two existing visibility keys temporarily and restores their
original values in a finally block. It is pinned to the dedicated test account.
"""
import getpass
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from supabase import create_client


EXPECTED_EMAIL = "capislocooficial@gmail.com"
EXPECTED_USER_ID = "e49bb209-43a3-4dba-9457-bd0f579f1e3c"
EXPECTED_PROFILE_ID = 90
CONCURRENT_CHANGES = {
    "basics.city": "private",
    "personality.mbti": "public",
}


def fail(message):
    print(f"FAIL: {message}")
    raise SystemExit(1)


def main():
    base_url = input("Supabase project URL: ").strip().rstrip("/")
    publishable_key = getpass.getpass("Supabase publishable key (hidden): ").strip()
    email = input(f"Test account email [{EXPECTED_EMAIL}]: ").strip() or EXPECTED_EMAIL
    password = getpass.getpass("Test account password (hidden): ")

    if email.lower() != EXPECTED_EMAIL:
        fail("Email does not match the pinned test account.")
    if not base_url.startswith("https://"):
        fail("The project URL must start with https://.")
    if not publishable_key.startswith("sb_publishable_"):
        fail("Use the publishable key, never a secret/service_role key.")
    if not password:
        fail("A password is required.")

    client = create_client(base_url, publishable_key)
    try:
        auth = client.auth.sign_in_with_password({"email": email, "password": password})
    except Exception:
        fail("Login failed. Check the test account credentials.")

    user = getattr(auth, "user", None)
    session = getattr(auth, "session", None)
    if (
        user is None
        or str(getattr(user, "id", "")) != EXPECTED_USER_ID
        or str(getattr(user, "email", "")).lower() != EXPECTED_EMAIL
        or session is None
        or not getattr(session, "access_token", None)
    ):
        fail("Authenticated identity does not match the pinned test account.")

    rows = (
        client.table("people").select("id, visibility")
        .eq("id", EXPECTED_PROFILE_ID)
        .eq("user_id", EXPECTED_USER_ID)
        .execute().data or []
    )
    if len(rows) != 1:
        fail("The expected test profile was not found.")
    original = rows[0].get("visibility") or {}

    for field_id, target in CONCURRENT_CHANGES.items():
        if field_id not in original:
            fail(f"Required visibility key is missing: {field_id}")
        if original[field_id] == target:
            fail(f"Test target already equals the original value: {field_id}")

    # This account's latest gender consent is a refusal. Publishing it must fail.
    try:
        client.rpc(
            "update_my_visibility",
            {"p_settings": {"basics.gender": "public"}},
        ).execute()
    except Exception:
        print("PASS: optional field cannot be made public after consent refusal.")
    else:
        fail("Unconsented gender visibility was unexpectedly accepted.")

    barrier = Barrier(2)

    def update_one(field_id, value):
        barrier.wait(timeout=15)
        return client.rpc(
            "update_my_visibility",
            {"p_settings": {field_id: value}},
        ).execute()

    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [
                pool.submit(update_one, field_id, value)
                for field_id, value in CONCURRENT_CHANGES.items()
            ]
            for future in futures:
                future.result(timeout=30)

        after_rows = (
            client.table("people").select("visibility")
            .eq("id", EXPECTED_PROFILE_ID)
            .eq("user_id", EXPECTED_USER_ID)
            .execute().data or []
        )
        if len(after_rows) != 1:
            fail("Could not read the test profile after concurrent updates.")

        after = after_rows[0].get("visibility") or {}
        for field_id, target in CONCURRENT_CHANGES.items():
            if after.get(field_id) != target:
                fail(f"Concurrent update was lost for {field_id}.")

        print("PASS: both concurrent visibility updates persisted.")
        print("PASS: independent JSON keys were merged without lost updates.")

    finally:
        # Restore only the two keys this test changed.
        restore = {field_id: original[field_id] for field_id in CONCURRENT_CHANGES}
        try:
            client.rpc(
                "update_my_visibility",
                {"p_settings": restore},
            ).execute()
            restored_rows = (
                client.table("people").select("visibility")
                .eq("id", EXPECTED_PROFILE_ID)
                .eq("user_id", EXPECTED_USER_ID)
                .execute().data or []
            )
            restored = restored_rows[0].get("visibility") or []
            if any(restored.get(key) != value for key, value in restore.items()):
                fail("CRITICAL: original visibility values were not fully restored.")
            print("PASS: original visibility values restored exactly for tested keys.")
        except Exception as error:
            fail(
                "CRITICAL: automatic restoration failed. Do not run more tests; "
                f"inspect profile 90 visibility immediately. Details: {error}"
            )


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nCancelled.")
        sys.exit(130)
