#!/usr/bin/env python3
"""Test profile-field editing through real authenticated Supabase HTTP requests.

Only the dedicated disposable test account/profile below is touched. Two fields
are changed temporarily and restored in a finally block.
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
TEST_VALUES = {
    "personality.mbti": ("MBTI", "INTJ"),
    "appearance.eye_color": ("Eye color", "brown"),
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
        fail("Email does not match the pinned disposable test account.")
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
        fail("Login failed. Check the disposable test account credentials.")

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
        client.table("people").select("id, user_id, data")
        .eq("id", EXPECTED_PROFILE_ID)
        .eq("user_id", EXPECTED_USER_ID)
        .execute().data or []
    )
    if len(rows) != 1:
        fail("The expected disposable test profile was not found.")

    original_data = rows[0].get("data") or {}
    original_values = {
        field_id: original_data.get(json_key)
        for field_id, (json_key, _) in TEST_VALUES.items()
    }

    def update(field_id, value):
        return client.rpc(
            "update_my_profile_field",
            {"p_field_id": field_id, "p_value": value},
        ).execute()

    # Confirm that consent-protected fields cannot use the generic editor.
    try:
        update("basics.gender", "woman")
    except Exception:
        print("PASS: consent-protected gender field is rejected.")
    else:
        fail("Generic editor unexpectedly accepted the protected gender field.")

    # Confirm required values cannot be cleared.
    try:
        update("basics.display_name", None)
    except Exception:
        print("PASS: required display name cannot be cleared.")
    else:
        fail("A required profile field was unexpectedly cleared.")

    barrier = Barrier(2)

    def update_concurrently(field_id, value):
        barrier.wait(timeout=15)
        update(field_id, value)

    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [
                pool.submit(update_concurrently, field_id, test_value)
                for field_id, (_, test_value) in TEST_VALUES.items()
            ]
            for future in futures:
                future.result(timeout=30)

        after_rows = (
            client.table("people").select("data")
            .eq("id", EXPECTED_PROFILE_ID)
            .eq("user_id", EXPECTED_USER_ID)
            .execute().data or []
        )
        if len(after_rows) != 1:
            fail("Could not read the test profile after concurrent updates.")

        after_data = after_rows[0].get("data") or {}
        for field_id, (json_key, test_value) in TEST_VALUES.items():
            if after_data.get(json_key) != test_value:
                fail(f"Concurrent update was lost for {field_id}.")

        print("PASS: both concurrent profile-field updates persisted.")
        print("PASS: independent JSON fields were merged without lost updates.")

    finally:
        # Restore exactly the two keys touched by this test.
        for field_id, (json_key, _) in TEST_VALUES.items():
            update(field_id, original_values[field_id])

        restored_rows = (
            client.table("people").select("data")
            .eq("id", EXPECTED_PROFILE_ID)
            .eq("user_id", EXPECTED_USER_ID)
            .execute().data or []
        )
        if len(restored_rows) != 1:
            fail("CRITICAL: could not verify profile restoration.")
        restored_data = restored_rows[0].get("data") or {}
        for field_id, (json_key, _) in TEST_VALUES.items():
            if restored_data.get(json_key) != original_values[field_id]:
                fail(f"CRITICAL: original value was not restored for {field_id}.")
        print("PASS: original profile values restored and verified.")

    print("PASS: authenticated profile-field editing HTTP test completed.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nCancelled.")
        sys.exit(130)
