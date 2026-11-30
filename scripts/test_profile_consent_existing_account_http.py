#!/usr/bin/env python3
"""Safely test independent profile-consent grants on an existing test account.

Run locally:
    python scripts/test_profile_consent_existing_account_http.py

The script authenticates as the pinned account, temporarily adds test values to
its existing profile, exercises authenticated consent RPCs, then revokes the
temporary grants and restores the exact original data and visibility JSON.
Consent ledger events are append-only and intentionally remain as an audit
trail. No account, profile, or ledger rows are deleted.
"""
import copy
import getpass
import sys
from pathlib import Path

# Running a script by path puts scripts/ (not the repository root) on sys.path.
REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from supabase import create_client

from legal import TERMS_VERSION


EXPECTED_EMAIL = "capislocooficial@gmail.com"
EXPECTED_USER_ID = "e49bb209-43a3-4dba-9457-bd0f579f1e3c"
EXPECTED_PROFILE_ID = 90

TEMPORARY_VALUES = {
    "Gender": "woman",
    "Interested in": "man",
    "Religion": "Agnostic",
}
CONSENT_DECISIONS = (
    ("gender", True),
    ("interested_in", False),
    ("religion", True),
)


def fail(message):
    print(f"FAIL: {message}")
    raise SystemExit(1)


def read_profile(client):
    rows = (
        client.table("people")
        .select("id, user_id, data, visibility")
        .eq("id", EXPECTED_PROFILE_ID)
        .eq("user_id", EXPECTED_USER_ID)
        .execute()
        .data
        or []
    )
    if len(rows) != 1:
        raise RuntimeError("Pinned profile was not returned exactly once.")
    return rows[0]


def update_profile(client, data, visibility):
    (
        client.table("people")
        .update({"data": data, "visibility": visibility})
        .eq("id", EXPECTED_PROFILE_ID)
        .eq("user_id", EXPECTED_USER_ID)
        .execute()
    )
    current = read_profile(client)
    if current.get("data") != data or current.get("visibility") != visibility:
        raise RuntimeError("Profile update did not persist exactly as requested.")


def record_consent(client, category, granted):
    (
        client.rpc(
            "record_profile_consent",
            {
                "p_consent_type": category,
                "p_granted": granted,
                "p_version": TERMS_VERSION if granted else None,
            },
        ).execute()
    )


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
        auth = client.auth.sign_in_with_password(
            {"email": email, "password": password}
        )
    except Exception:
        fail("Login failed. Check the account credentials.")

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

    try:
        original = read_profile(client)
    except Exception as error:
        fail(f"Could not safely read the pinned profile: {type(error).__name__}")

    original_data = copy.deepcopy(original.get("data"))
    original_visibility = copy.deepcopy(original.get("visibility"))
    temporary_data = copy.deepcopy(original_data or {})
    temporary_data.update(TEMPORARY_VALUES)

    print(f"Verified account and profile ID {EXPECTED_PROFILE_ID}.")
    print("The script will temporarily change only profile data/visibility,")
    print("then restore their exact original JSON. No rows will be deleted.")

    temporary_values_written = False
    test_error = None
    cleanup_errors = []

    try:
        # Set this before the request so even an ambiguous/partial update
        # triggers the restoration path in finally.
        temporary_values_written = True
        update_profile(client, temporary_data, original_visibility)

        for category, granted in CONSENT_DECISIONS:
            record_consent(client, category, granted)

        tested = read_profile(client)
        tested_data = tested.get("data") or {}
        if tested_data.get("Gender") != TEMPORARY_VALUES["Gender"]:
            raise RuntimeError("Granted Gender value was not retained.")
        if tested_data.get("Religion") != TEMPORARY_VALUES["Religion"]:
            raise RuntimeError("Granted Religion value was not retained.")
        if "Interested in" in tested_data:
            raise RuntimeError("Declined Interested in value was not removed.")

        print("PASS: Gender consent granted independently.")
        print("PASS: Interested in consent declined independently.")
        print("PASS: Religion consent granted independently.")

    except Exception as error:
        test_error = error

    finally:
        if temporary_values_written:
            # Record explicit revocations for the temporary grants. The
            # declined category is also revoked to leave no temporary value.
            for category in ("gender", "interested_in", "religion"):
                try:
                    record_consent(client, category, False)
                except Exception as error:
                    cleanup_errors.append(
                        f"Could not revoke {category}: {type(error).__name__}"
                    )

            try:
                update_profile(client, original_data, original_visibility)
                restored = read_profile(client)
                if (
                    restored.get("data") != original_data
                    or restored.get("visibility") != original_visibility
                ):
                    raise RuntimeError("Restored profile differs from original.")
                print("PASS: original profile data and visibility restored exactly.")
            except Exception as error:
                cleanup_errors.append(
                    "CRITICAL: original profile restoration failed: "
                    f"{type(error).__name__}"
                )

    if cleanup_errors:
        for item in cleanup_errors:
            print(f"WARNING: {item}")
        fail(
            "The test did not finish cleanly. Do not rerun it; inspect the "
            "profile and consent ledger before any further action."
        )

    if test_error is not None:
        fail(
            "Consent integration test failed after cleanup. "
            f"Error type: {type(test_error).__name__}. "
            "Original profile data/visibility were restored."
        )

    print("PASS: authenticated consent RPC integration test completed.")
    print(f"CONSENT_POLICY_VERSION={TERMS_VERSION}")
    print("The append-only ledger now contains grant/revocation audit events.")
    print("Verify those events with the read-only SQL check before documenting.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nCancelled.")
        sys.exit(130)
