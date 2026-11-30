#!/usr/bin/env python3
"""Delete the disposable account created by the Incluna signup-hook test.

This script is intentionally pinned to the exact test email and Auth UUID.
It requests the password locally, verifies the authenticated identity, then
calls the production delete-account Edge Function with the user's JWT.
"""
import getpass
import json
import sys
import urllib.error
import urllib.request


EXPECTED_EMAIL = "wacok32610@jobkeeping.com"
EXPECTED_USER_ID = "0046b5a3-9b52-4fd2-9f66-1b4b50dd3277"


def request_json(url, method, headers, payload=None):
    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    request = urllib.request.Request(
        url, data=body, headers=headers, method=method
    )
    try:
        with urllib.request.urlopen(request, timeout=45) as response:
            raw = response.read().decode("utf-8", errors="replace")
            try:
                return response.status, json.loads(raw) if raw else None
            except json.JSONDecodeError:
                return response.status, raw
    except urllib.error.HTTPError as error:
        raw = error.read().decode("utf-8", errors="replace")
        try:
            data = json.loads(raw) if raw else None
        except json.JSONDecodeError:
            data = raw
        return error.code, data


def fail(message):
    print(f"FAIL: {message}")
    raise SystemExit(1)


def main():
    base_url = input("Supabase project URL: ").strip().rstrip("/")
    publishable_key = getpass.getpass("Supabase publishable key (hidden): ").strip()
    email = input(f"Confirm test email [{EXPECTED_EMAIL}]: ").strip()
    password = getpass.getpass("Test account password (hidden): ")

    email = email or EXPECTED_EMAIL
    if email.lower() != EXPECTED_EMAIL:
        fail("Email does not match the disposable test account.")
    if not base_url.startswith("https://"):
        fail("The project URL must start with https://.")
    if not publishable_key.startswith("sb_publishable_"):
        fail("Use the publishable key, never a secret/service_role key.")

    common = {"apikey": publishable_key}
    status, auth = request_json(
        base_url + "/auth/v1/token?grant_type=password",
        "POST",
        {**common, "Content-Type": "application/json"},
        {"email": email, "password": password},
    )
    if status != 200 or not isinstance(auth, dict):
        fail(f"Login failed (HTTP {status}): {auth!r}")

    user = auth.get("user") or {}
    if user.get("id") != EXPECTED_USER_ID or user.get("email", "").lower() != EXPECTED_EMAIL:
        fail("Authenticated identity does not match the exact test account; nothing was deleted.")

    token = auth.get("access_token")
    if not token:
        fail("Auth did not return an access token; nothing was deleted.")

    print("Identity verified. Target is the disposable signup-hook test account.")
    confirmation = input('Type EXCLUIR to permanently delete this test account: ').strip()
    if confirmation != "EXCLUIR":
        fail("Confirmation did not match; nothing was deleted.")

    status, result = request_json(
        base_url + "/functions/v1/delete-account",
        "POST",
        {
            **common,
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
        },
        {"confirmation": "excluir"},
    )
    if status != 200 or not isinstance(result, dict) or result.get("success") is not True:
        fail(f"Deletion was not confirmed (HTTP {status}): {result!r}")

    print("PASS: delete-account confirmed deletion of the test account.")
    print("The Auth user, consent ledger rows and related account data should now be removed.")
    print("A separate database verification will confirm the final state.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nCancelled.")
        sys.exit(130)
