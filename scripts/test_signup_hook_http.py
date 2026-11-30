#!/usr/bin/env python3
"""Negative HTTP tests for the Incluna Before User Created Auth Hook.

Run locally:
    python scripts/test_signup_hook_http.py

The test sends three invalid signup requests, each omitting one required
declaration. It uses reserved .invalid email addresses and random passwords.
If the Hook is disabled/misconfigured and a user is unexpectedly created,
the script stops immediately and prints the created user ID for cleanup.
"""
import getpass
import json
import secrets
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid


REQUIRED_FLAGS = ("adult_declaration", "terms_accepted", "privacy_accepted")


def post_json(url, headers, payload):
    body = json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=body,
        headers={**headers, "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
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

    if not base_url.startswith("https://"):
        fail("The project URL must start with https://.")
    if not publishable_key.startswith("sb_publishable_"):
        fail("Use the publishable key (sb_publishable_...), never a secret/service_role key.")

    signup_url = base_url + "/auth/v1/signup"
    headers = {"apikey": publishable_key}
    version = "2026-11-draft-5"

    for missing_flag in REQUIRED_FLAGS:
        metadata = {
            "adult_declaration": True,
            "terms_accepted": True,
            "privacy_accepted": True,
            "terms_version": version,
        }
        metadata[missing_flag] = False
        email = f"incluna-hook-{missing_flag}-{uuid.uuid4().hex[:12]}@example.invalid"
        payload = {
            "email": email,
            "password": secrets.token_urlsafe(24),
            "data": metadata,
        }
        status, response = post_json(signup_url, headers, payload)

        if status in (200, 201):
            user_id = response.get("id") if isinstance(response, dict) else None
            if isinstance(response, dict) and isinstance(response.get("user"), dict):
                user_id = response["user"].get("id", user_id)
            print(f"UNEXPECTED USER CREATION: {email}; user_id={user_id!r}")
            fail(
                f"Auth accepted signup without {missing_flag} (HTTP {status}). "
                "The Hook may not be active or may be misconfigured. "
                "Stop here; do not run further cases."
            )

        if status != 400:
            fail(
                f"Expected HTTP 400 when {missing_flag} is false; got HTTP {status}. "
                f"Response: {response!r}"
            )

        print(f"PASS: missing {missing_flag} rejected (HTTP 400).")

    print("\nALL NEGATIVE SIGNUP HOOK TESTS PASSED.")
    print("No valid account was created and no confirmation email was requested.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nCancelled.")
        sys.exit(130)
