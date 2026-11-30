#!/usr/bin/env python3
"""Authenticated integration test for profile creation and independent consents.

Run locally:
    python scripts/test_profile_consent_http.py

Uses the existing disposable, profile-free test account pinned below. It
creates one profile through the real db.save_person() application function and
the authenticated Supabase client. The profile is intentionally left in place
so its three ledger events can be verified with a read-only SQL query before
the account is removed with scripts/cleanup_profile_consent_test_account.py.
"""
import getpass
import sys
from unittest.mock import patch

from supabase import create_client

import db
from legal import TERMS_VERSION


EXPECTED_EMAIL = "gustavohenrique55546@gmail.com"
EXPECTED_USER_ID = "4b8a969e-2846-49c6-bdfd-df094de65fb8"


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
        auth = client.auth.sign_in_with_password(
            {"email": email, "password": password}
        )
    except Exception:
        fail("Login failed. Check the test account credentials.")

    user = getattr(auth, "user", None)
    if (
        user is None
        or str(getattr(user, "id", "")) != EXPECTED_USER_ID
        or str(getattr(user, "email", "")).lower() != EXPECTED_EMAIL
    ):
        fail("Authenticated identity does not match the pinned test account.")

    session = getattr(auth, "session", None)
    if session is None or not getattr(session, "access_token", None):
        fail("Auth did not provide a user session.")

    existing = (
        client.table("people")
        .select("id")
        .eq("user_id", EXPECTED_USER_ID)
        .execute()
        .data
        or []
    )
    if existing:
        fail(
            "The test account already has a profile. No changes were made; "
            "do not run this test against an account with a profile."
        )

    profile_data = {
        "Name": "Incluna Consent Integration Test",
        "Age": 25,
        "City": "Paris",
        "Looking for": "friendship",
        "Relationship status": "single",
        "Relationship type": "monogamous",
        "Gender": "woman",
        "Interested in": "man",
        "Religion": "Agnostic",
    }
    decisions = {
        "gender": True,
        "interested_in": False,
        "religion": True,
    }

    try:
        # Exercise the exact persistence function used by Streamlit onboarding,
        # while keeping the real Supabase client authenticated with this user.
        with patch.object(db, "get_client", return_value=client):
            profile_id = db.save_person(
                profile_data,
                consents=decisions,
                consent_version=TERMS_VERSION,
            )

        rows = (
            client.table("people")
            .select("id, data, visibility")
            .eq("id", profile_id)
            .eq("user_id", EXPECTED_USER_ID)
            .execute()
            .data
            or []
        )
        if len(rows) != 1:
            fail("Created profile could not be read back by its owner.")

        stored = rows[0].get("data") or {}
        if stored.get("Gender") != "woman":
            fail("Granted Gender value was not persisted.")
        if stored.get("Religion") != "Agnostic":
            fail("Granted Religion value was not persisted.")
        if "Interested in" in stored:
            fail("Declined Interested in value was persisted.")

    except SystemExit:
        raise
    except Exception as error:
        fail(
            "Authenticated profile creation or consent RPC failed. "
            f"Error type: {type(error).__name__}. No credentials were printed."
        )

    print("PASS: authenticated profile creation succeeded through db.save_person().")
    print(f"CREATED_PROFILE_ID={profile_id}")
    print("PASS: Gender grant and Religion grant values were persisted.")
    print("PASS: declined Interested in value was not persisted.")
    print("PASS: all three consent RPC calls completed without error.")
    print(f"CONSENT_POLICY_VERSION={TERMS_VERSION}")
    print()
    print("The test profile is intentionally still present for a read-only SQL")
    print("verification of the three private.consent_events rows.")
    print("After that verification, run:")
    print("  python scripts/cleanup_profile_consent_test_account.py")
    print("Do not rerun this test before cleanup; it is pinned to this one account.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nCancelled.")
        sys.exit(130)
