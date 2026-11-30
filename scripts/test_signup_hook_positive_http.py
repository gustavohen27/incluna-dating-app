#!/usr/bin/env python3
"""Positive HTTP test for the Incluna Before User Created Auth Hook.

Run locally:
    python scripts/test_signup_hook_positive_http.py

Creates one disposable test account using the real signup endpoint. Use an
email inbox you control because Supabase may send a confirmation email. The
email, password, invite code and publishable key are entered locally; secrets
are not printed or written to disk. The script prints the created Auth user ID
so the consent ledger can be checked and the test account can then be removed.
"""
import getpass
import json
import sys
import urllib.error
import urllib.request


def post_json(url, headers, payload):
    body = json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=body,
        headers={**headers, "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=45) as response:
            raw = response.read().decode("utf-8", errors="replace")
            try:
                data = json.loads(raw) if raw else None
            except json.JSONDecodeError:
                data = raw
            return response.status, data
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
    email = input("Fresh test email (must be an inbox you control): ").strip()
    password = getpass.getpass("Temporary test password (hidden): ")
    invite_code = getpass.getpass("Incluna invite code (hidden): ").strip()

    if not base_url.startswith("https://"):
        fail("The project URL must start with https://.")
    if not publishable_key.startswith("sb_publishable_"):
        fail("Use the publishable key (sb_publishable_...), never a secret/service_role key.")
    if not email or "@" not in email:
        fail("Enter a valid test email address.")
    if len(password) < 8:
        fail("The temporary password must contain at least 8 characters.")
    if not invite_code:
        fail("An invite code is required for the current signup flow.")

    payload = {
        "email": email,
        "password": password,
        "data": {
            "invite_code": invite_code,
            "adult_declaration": True,
            "terms_accepted": True,
            "privacy_accepted": True,
            "terms_version": "2026-11-draft-5",
        },
    }
    status, response = post_json(
        base_url + "/auth/v1/signup",
        {"apikey": publishable_key},
        payload,
    )

    if status not in (200, 201):
        fail(f"Valid signup was not accepted (HTTP {status}). Response: {response!r}")

    user_id = None
    if isinstance(response, dict):
        user_id = response.get("id")
        if isinstance(response.get("user"), dict):
            user_id = response["user"].get("id", user_id)
    if not user_id:
        fail(f"Signup returned HTTP {status}, but no user ID could be read: {response!r}")

    print(f"PASS: valid mandatory declarations accepted (HTTP {status}).")
    print(f"CREATED_TEST_USER_ID={user_id}")
    print("A confirmation email may have been sent, depending on Auth settings.")
    print("Do not rerun with the same email. Share only the user ID, not credentials.")
    print("The test account must be checked in private.consent_events and then deleted.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nCancelled.")
        sys.exit(130)
