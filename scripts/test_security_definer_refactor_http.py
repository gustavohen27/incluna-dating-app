#!/usr/bin/env python3
"""HTTP smoke test for the refactored public helper RPCs.

Uses one existing test account. No profile, block, photo, or account data is changed.
"""
import getpass
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from supabase import create_client

EXPECTED_EMAIL = "teste7@gmail.com"
EXPECTED_USER_ID = "db7d3a1d-2961-4828-a925-846de0936a6a"
EXPECTED_PROFILE_ID = 89
RPC_NAMES = (
    "account_can_write",
    "can_view_profile_photo",
    "discover_profiles",
    "discover_profile_photos",
    "hidden_ids",
)
ALLOWED_PUBLIC_FIELDS = {
    "Name", "Age", "City", "Looking for", "Relationship status",
    "Relationship type", "Gender", "Interested in", "MBTI", "Enneagram",
    "Socionics", "Alignment", "Instinctual Variant", "Tritype",
    "Temperaments", "Big 5 (SLOAN)", "Classic Jungian",
    "Big 5 Extraversion", "Big 5 Neuroticism",
    "Big 5 Conscientiousness", "Big 5 Agreeableness", "Big 5 Openness",
    "Hair color", "Hair type", "Body type", "Body shape", "Nose type",
    "Eye shape", "Eye color", "Face shape", "Gym", "Children", "Religion",
    "Education level", "Drink", "Smoke", "Zodiac",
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

    anonymous = create_client(base_url, publishable_key)
    for name in RPC_NAMES:
        try:
            if name == "can_view_profile_photo":
                anonymous.rpc(name, {"object_name": "not-a-real-user/not-a-real-photo"}).execute()
            else:
                anonymous.rpc(name, {}).execute()
        except Exception as exc:
            status = getattr(exc, "code", None) or getattr(exc, "status_code", None)
            # Supabase/PostgREST may represent a denied function as 401 or 403.
            if status not in (401, 403, "401", "403"):
                message = str(exc).lower()
                if "401" not in message and "403" not in message and "permission" not in message:
                    fail(f"Anonymous {name} call failed for an unexpected reason: {exc}")
        else:
            fail(f"Anonymous call to {name} unexpectedly succeeded.")
    print("PASS: all five public helper RPCs reject anonymous calls.")

    client = create_client(base_url, publishable_key)
    try:
        auth = client.auth.sign_in_with_password({"email": email, "password": password})
    except Exception:
        fail("Login failed. Check the account credentials.")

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

    own = (
        client.table("people").select("id")
        .eq("id", EXPECTED_PROFILE_ID)
        .eq("user_id", EXPECTED_USER_ID)
        .execute().data or []
    )
    if len(own) != 1:
        fail("The pinned test account no longer has its expected profile.")

    active = client.rpc("account_can_write", {}).execute().data
    if active is not True:
        fail("account_can_write did not return true for the active test account.")
    print("PASS: authenticated account_can_write wrapper reaches the private helper.")

    profiles = client.rpc("discover_profiles", {}).execute().data or []
    discovered_ids = set()
    for row in profiles:
        profile_id = row.get("profile_id")
        public_data = row.get("public_data")
        if profile_id == EXPECTED_PROFILE_ID:
            fail("discover_profiles returned the caller's own profile.")
        if not isinstance(public_data, dict):
            fail("discover_profiles returned an invalid public_data value.")
        unexpected = set(public_data) - ALLOWED_PUBLIC_FIELDS
        if unexpected:
            fail(f"discover_profiles returned unexpected field labels: {sorted(unexpected)}")
        discovered_ids.add(profile_id)
    print("PASS: discover_profiles returns valid public projections and excludes the caller.")

    photos = client.rpc("discover_profile_photos", {}).execute().data or []
    for row in photos:
        if row.get("profile_id") not in discovered_ids:
            fail("A discovered photo belongs to a profile not returned by discover_profiles.")
        path = row.get("photo_path")
        if not isinstance(path, str) or not path:
            fail("discover_profile_photos returned an invalid path.")
    print("PASS: discover_profile_photos only returns paths for discovered profiles.")

    hidden = client.rpc("hidden_ids", {}).execute().data or []
    if not isinstance(hidden, list):
        fail("hidden_ids did not return a list.")
    print("PASS: authenticated hidden_ids wrapper executes successfully.")

    allowed = client.rpc(
        "can_view_profile_photo",
        {"object_name": "not-a-real-user/not-a-real-photo"},
    ).execute().data
    if allowed is not False:
        fail("can_view_profile_photo did not reject a nonexistent photo path.")
    print("PASS: can_view_profile_photo rejects a nonexistent photo path.")

    print("ALL HELPER RPC HTTP TESTS PASSED.")
    print("No profile, block, photo, or account data was changed.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nCancelled.")
        sys.exit(130)
