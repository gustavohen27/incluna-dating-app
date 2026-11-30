#!/usr/bin/env python3
"""Verify an authenticated user cannot read or update another user's profile.

This is a read-only/denied-write HTTP test. It does not alter either profile.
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
OWN_PROFILE_ID = 89
OTHER_PROFILE_ID = 90
OTHER_USER_ID = "e49bb209-43a3-4dba-9457-bd0f579f1e3c"


def fail(message):
    print(f"FAIL: {message}")
    raise SystemExit(1)


def main():
    base_url = input("Supabase project URL: ").strip().rstrip("/")
    publishable_key = getpass.getpass("Supabase publishable key (hidden): ").strip()
    email = input(f"Test account email [{EXPECTED_EMAIL}]: ").strip() or EXPECTED_EMAIL
    password = getpass.getpass("Test account password (hidden): ")

    if email.lower() != EXPECTED_EMAIL:
        fail("Email does not match the pinned visitor account.")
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
        fail("Authenticated identity does not match the pinned visitor account.")

    own_rows = (
        client.table("people").select("id, user_id")
        .eq("id", OWN_PROFILE_ID).eq("user_id", EXPECTED_USER_ID).execute().data or []
    )
    if len(own_rows) != 1:
        fail("The visitor cannot read its own expected profile.")

    other_rows = (
        client.table("people").select("id, user_id")
        .eq("id", OTHER_PROFILE_ID).eq("user_id", OTHER_USER_ID).execute().data or []
    )
    if other_rows:
        fail("Cross-account SELECT unexpectedly returned another user's profile.")
    print("PASS: authenticated visitor can read its own profile.")
    print("PASS: cross-account SELECT returned no rows.")

    # Harmless sentinel key: if RLS were bypassed this would alter the other
    # profile, so require UPDATE ... RETURNING to affect exactly zero rows.
    result = (
        client.table("people")
        .update({"data": {"__incluna_security_probe__": "must_not_persist"}})
        .eq("id", OTHER_PROFILE_ID)
        .eq("user_id", OTHER_USER_ID)
        .select("id")
        .execute()
    )
    changed = result.data or []
    if changed:
        fail("CRITICAL: cross-account UPDATE returned a modified row.")
    print("PASS: cross-account UPDATE was denied (zero rows affected).")
    print("No profile data was changed by this test.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\\nCancelled.")
        sys.exit(130)
