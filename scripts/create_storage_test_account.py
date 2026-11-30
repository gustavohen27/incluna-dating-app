#!/usr/bin/env python3
"""Create one disposable Incluna account for authenticated Storage/RLS tests.

Run locally:
    python scripts/create_storage_test_account.py

Use an email inbox you control. The script creates only the Auth user; it does
not create a profile, upload photos, or grant photo consent. Complete onboarding
in the app and explicitly enable photo consent before running Storage tests.
Credentials and invite code are entered locally and are never printed/saved.
"""
import getpass
import json
import sys
import urllib.error
import urllib.request

TERMS_VERSION = "2026-11-draft-6"


def post_json(url, headers, payload):
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={**headers, "Content-Type": "application/json"},
        method="POST",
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
    base_url = input(
        "Supabase project URL [https://jgxkfuwucshbvfbexrtl.supabase.co]: "
    ).strip().rstrip("/") or "https://jgxkfuwucshbvfbexrtl.supabase.co"
    publishable_key = getpass.getpass(
        "Supabase publishable key (hidden): "
    ).strip()
    email = input("New test email (an inbox you control): ").strip().lower()
    password = getpass.getpass("Temporary test password (hidden): ")
    invite_code = getpass.getpass("Incluna invite code (hidden): ").strip()

    if not base_url.startswith("https://"):
        fail("The project URL must start with https://.")
    if not publishable_key.startswith("sb_publishable_"):
        fail("Use a publishable key (sb_publishable_...), never a secret/service_role key.")
    if not email or "@" not in email:
        fail("Enter a valid, unused email address whose inbox you can access.")
    if len(password) < 12:
        fail("Use a temporary password with at least 12 characters.")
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
            "terms_version": TERMS_VERSION,
        },
    }
    status, response = post_json(
        base_url + "/auth/v1/signup",
        {"apikey": publishable_key},
        payload,
    )
    if status not in (200, 201) or not isinstance(response, dict):
        fail(
            f"Signup was not accepted (HTTP {status}). "
            f"Response: {response!r}. Do not retry repeatedly if rate-limited."
        )

    user = response.get("user") if isinstance(response.get("user"), dict) else response
    user_id = user.get("id")
    returned_email = (user.get("email") or "").lower()
    if not user_id or returned_email != email:
        fail("Signup response did not identify the requested email; verify Auth before retrying.")

    print("PASS: disposable Auth account created.")
    print(f"STORAGE_TEST_EMAIL={email}")
    print(f"STORAGE_TEST_USER_ID={user_id}")
    print(f"TERMS_VERSION={TERMS_VERSION}")
    print("A confirmation email may have been sent. Confirm it if required.")
    print("Next: sign in to Incluna, complete onboarding, and explicitly grant photo consent.")
    print("Do not upload personal photos; use a synthetic/test image only.")
    print("Keep the temporary password locally for the later authenticated Storage tests.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\\nCancelled.")
        sys.exit(130)
