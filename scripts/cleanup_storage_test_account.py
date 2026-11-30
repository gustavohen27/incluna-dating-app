#!/usr/bin/env python3
"""Remove the disposable account used by the profile-photo Storage RLS test.

Run only after the assistant has verified the profile and consent ledger rows:
    python scripts/cleanup_storage_test_account.py

The script is pinned to one exact test email and UUID and calls the existing
delete-account Edge Function with that user's JWT. It never uses service_role.
"""
import getpass
import json
import sys
import urllib.error
import urllib.request


EXPECTED_EMAIL = "capes61845@jobkeeping.com"
EXPECTED_USER_ID = "c78678bb-e155-49a1-8593-05bd4cfea829"


def request_json(url, headers, payload):
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={**headers, "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=45) as response:
            raw = response.read().decode("utf-8", errors="replace")
            return response.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as error:
        raw = error.read().decode("utf-8", errors="replace")
        try:
            return error.code, json.loads(raw) if raw else None
        except json.JSONDecodeError:
            return error.code, raw


def fail(message):
    print(f"FAIL: {message}")
    raise SystemExit(1)


def main():
    base_url = input("Supabase project URL: ").strip().rstrip("/")
    publishable_key = getpass.getpass("Supabase publishable key (hidden): ").strip()
    email = input(f"Confirm test email [{EXPECTED_EMAIL}]: ").strip() or EXPECTED_EMAIL
    password = getpass.getpass("Test account password (hidden): ")

    if email.lower() != EXPECTED_EMAIL:
        fail("Email does not match the exact disposable test account.")
    if not base_url.startswith("https://"):
        fail("The project URL must start with https://.")
    if not publishable_key.startswith("sb_publishable_"):
        fail("Use the publishable key, never a secret/service_role key.")

    status, auth = request_json(
        base_url + "/auth/v1/token?grant_type=password",
        {
            "apikey": publishable_key,
            "Content-Type": "application/json",
        },
        {"email": email, "password": password},
    )
    if status != 200 or not isinstance(auth, dict):
        fail(f"Login failed (HTTP {status}); nothing was deleted.")

    user = auth.get("user") or {}
    token = auth.get("access_token")
    if (
        user.get("id") != EXPECTED_USER_ID
        or user.get("email", "").lower() != EXPECTED_EMAIL
        or not token
    ):
        fail("Authenticated identity mismatch; nothing was deleted.")

    print("Identity verified: exact disposable profile-photo Storage test account.")
    confirmation = input(
        "Type EXCLUIR to permanently delete profile 97, its three test-account photos, consent events and all associated data: "
    ).strip()
    if confirmation != "EXCLUIR":
        fail("Confirmation did not match; nothing was deleted.")

    status, result = request_json(
        base_url + "/functions/v1/delete-account",
        {
            "apikey": publishable_key,
            "Authorization": f"Bearer {token}",
        },
        {"confirmation": "excluir"},
    )
    if status != 200 or not isinstance(result, dict) or result.get("success") is not True:
        fail(f"Deletion was not confirmed (HTTP {status}); inspect before retrying.")

    print("PASS: delete-account confirmed deletion of the disposable test account.")
    print("Profile 97, its three original photo objects, and consent ledger rows should have been removed by the existing flow.")
    print("A separate read-only database query should confirm zero residual rows.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nCancelled.")
        sys.exit(130)
