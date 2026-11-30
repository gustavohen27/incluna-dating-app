#!/usr/bin/env python3
"""HTTP regression test for Incluna discovery RPCs.

Run locally:
    python scripts/test_discovery_http.py

Uses only Python's standard library. Prompts for the visitor account password
locally with getpass; never prints or stores credentials/tokens.
"""
import getpass
import json
import sys
import urllib.error
import urllib.parse
import urllib.request


EXPECTED_PROFILE_ID = 90
EXPECTED_PUBLIC_DATA = {"Age": 25, "City": "Paris"}
RPCS = ("discover_profiles", "discover_profile_photos", "hidden_ids")


def request_json(url, headers, payload=None):
    body = None if payload is None else json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=body,
        headers={**headers, **({"Content-Type": "application/json"} if body else {})},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            raw = response.read().decode("utf-8")
            return response.status, json.loads(raw) if raw else None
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
    email = input("Visitor test account email: ").strip()
    password = getpass.getpass("Visitor account password (hidden): ")

    if not base_url.startswith("https://"):
        fail("The project URL must start with https://.")
    if not publishable_key.startswith("sb_publishable_"):
        fail("Use the publishable key (sb_publishable_...), never a secret/service_role key.")
    if not email or not password:
        fail("Email and password are required.")

    base_headers = {"apikey": publishable_key}
    auth_url = base_url + "/auth/v1/token?" + urllib.parse.urlencode(
        {"grant_type": "password"}
    )
    status, auth_data = request_json(
        auth_url, base_headers, {"email": email, "password": password}
    )
    if status != 200 or not isinstance(auth_data, dict) or not auth_data.get("access_token"):
        fail(f"Visitor login failed (HTTP {status}). Check the test account credentials.")
    token = auth_data["access_token"]
    auth_headers = {
        **base_headers,
        "Authorization": "Bearer " + token,
    }

    # Anonymous requests must not execute any discovery RPC.
    for rpc in RPCS:
        status, _ = request_json(
            f"{base_url}/rest/v1/rpc/{rpc}", base_headers, {}
        )
        if status not in (401, 403):
            fail(f"Anonymous {rpc} request was not denied (HTTP {status}).")
        print(f"PASS: anonymous {rpc} denied (HTTP {status}).")

    # Authenticated requests must be scoped to the visitor and return only
    # the target profile's explicitly public projection.
    status, profiles = request_json(
        f"{base_url}/rest/v1/rpc/discover_profiles", auth_headers, {}
    )
    if status != 200 or not isinstance(profiles, list):
        fail(f"Authenticated discover_profiles failed (HTTP {status}).")
    target = [row for row in profiles if row.get("profile_id") == EXPECTED_PROFILE_ID]
    if len(target) != 1:
        fail(f"Expected exactly one discovery result for profile {EXPECTED_PROFILE_ID}; found {len(target)}.")
    public_data = target[0].get("public_data")
    if public_data != EXPECTED_PUBLIC_DATA:
        fail(f"Unexpected public projection for profile {EXPECTED_PROFILE_ID}: {public_data!r}")
    if any(key in public_data for key in ("Name", "Gender", "MBTI", "Enneagram")):
        fail("A private profile field appeared in the public projection.")
    print("PASS: authenticated discovery returned profile 90 with only Age and City.")

    status, photos = request_json(
        f"{base_url}/rest/v1/rpc/discover_profile_photos", auth_headers, {}
    )
    if status != 200 or photos != []:
        fail(f"Expected no public photos for profile 90; HTTP {status}, response {photos!r}.")
    print("PASS: authenticated photo discovery returned no photos (expected).")

    status, hidden = request_json(
        f"{base_url}/rest/v1/rpc/hidden_ids", auth_headers, {}
    )
    if status != 200 or hidden != []:
        fail(f"Expected no hidden IDs for visitor account; HTTP {status}, response {hidden!r}.")
    print("PASS: authenticated hidden_ids returned an empty list.")

    print("\nALL HTTP DISCOVERY TESTS PASSED.")
    print("No database rows, profile data, photos, or account settings were modified.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nCancelled.")
        sys.exit(130)
