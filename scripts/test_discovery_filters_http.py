#!/usr/bin/env python3
"""Read-only HTTP tests for Incluna discovery filtering and public-field privacy.

The test uses two pinned disposable accounts:
- viewer: profile 89 (teste7@gmail.com)
- candidate: profile 90 (capislocooficial@gmail.com)

No rows, profile values, visibility settings, or storage objects are changed.
Run from the repository root:
    python scripts/test_discovery_filters_http.py
"""
import getpass
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from supabase import create_client

PROJECT_URL = "https://jgxkfuwucshbvfbexrtl.supabase.co"
VIEWER_EMAIL = "teste7@gmail.com"
VIEWER_USER_ID = "db7d3a1d-2961-4828-a925-846de0936a6a"
VIEWER_PROFILE_ID = 89
CANDIDATE_EMAIL = "capislocooficial@gmail.com"
CANDIDATE_USER_ID = "e49bb209-43a3-4dba-9457-bd0f579f1e3c"
CANDIDATE_PROFILE_ID = 90


def fail(message):
    raise RuntimeError(message)


def login(email, expected_user_id, password, key):
    client = create_client(PROJECT_URL, key)
    auth = client.auth.sign_in_with_password({"email": email, "password": password})
    user = getattr(auth, "user", None)
    session = getattr(auth, "session", None)
    if (
        user is None
        or str(getattr(user, "id", "")) != expected_user_id
        or str(getattr(user, "email", "")).lower() != email
        or session is None
        or not getattr(session, "access_token", None)
    ):
        fail("Authenticated identity did not match the pinned disposable account " + email)
    return client


def search(client, filters=None, mode="friendship"):
    response = client.rpc(
        "discover_profiles_filtered",
        {"p_filters": filters or {}, "p_mode": mode},
    ).execute()
    return response.data or []


def expect_rejected(callback, label):
    try:
        callback()
    except Exception:
        print("PASS: " + label)
        return
    fail("Invalid input was unexpectedly accepted: " + label)


def main():
    url = input("Supabase project URL [" + PROJECT_URL + "]: ").strip() or PROJECT_URL
    if url.rstrip("/") != PROJECT_URL:
        fail("Safety stop: this test is pinned to the Incluna production project.")

    key = getpass.getpass("Supabase publishable key (hidden): ").strip()
    if not key.startswith("sb_publishable_"):
        fail("Use the publishable key only; never use a secret/service_role key.")

    viewer_password = getpass.getpass("Viewer account password (teste7@gmail.com, hidden): ")
    candidate_password = getpass.getpass("Candidate account password (capislocooficial@gmail.com, hidden): ")
    viewer = login(VIEWER_EMAIL, VIEWER_USER_ID, viewer_password, key)
    candidate = login(CANDIDATE_EMAIL, CANDIDATE_USER_ID, candidate_password, key)

    candidate_rows = (
        candidate.table("people").select("id, user_id, data, visibility")
        .eq("id", CANDIDATE_PROFILE_ID).eq("user_id", CANDIDATE_USER_ID)
        .execute().data or []
    )
    viewer_rows = (
        viewer.table("people").select("id, user_id")
        .eq("id", VIEWER_PROFILE_ID).eq("user_id", VIEWER_USER_ID)
        .execute().data or []
    )
    if len(candidate_rows) != 1 or len(viewer_rows) != 1:
        fail("Pinned test profiles were not found. No changes were made.")

    candidate_data = candidate_rows[0].get("data") or {}
    visibility = candidate_rows[0].get("visibility") or {}
    if (
        candidate_data.get("Age") != 25
        or candidate_data.get("City") != "Paris"
        or candidate_data.get("MBTI") != "ENTP"
        or visibility.get("basics.age") != "public"
        or visibility.get("basics.city") != "public"
        or visibility.get("personality.mbti") == "public"
    ):
        fail("Candidate fixture values/visibility changed. Stop rather than testing stale assumptions.")

    baseline = search(viewer)
    candidate_result = next((row for row in baseline if row.get("profile_id") == CANDIDATE_PROFILE_ID), None)
    if candidate_result is None:
        fail("Candidate is not discoverable in the baseline. Check account status or blocks; no data was changed.")

    public_data = candidate_result.get("public_data") or {}
    if public_data.get("Age") != 25 or public_data.get("City") != "Paris":
        fail("Public Age/City fields were not projected correctly.")
    if "MBTI" in public_data or "Name" in public_data or "Looking for" in public_data:
        fail("A private candidate field leaked into the discovery projection.")
    print("PASS: discovery returns only candidate fields explicitly marked public.")
    print("PASS: private MBTI, name, and relationship intent are absent from the public projection.")

    age_results = search(viewer, {"basics.age": {"min": 25, "max": 25}})
    if CANDIDATE_PROFILE_ID not in {row.get("profile_id") for row in age_results}:
        fail("Exact public age filter did not return the candidate.")
    print("PASS: numeric age range filters against public data.")

    city_results = search(viewer, {"basics.city": "Paris"})
    if CANDIDATE_PROFILE_ID not in {row.get("profile_id") for row in city_results}:
        fail("City substring filter did not return the candidate.")
    print("PASS: city filter matches the public city field.")

    private_results = search(viewer, {"personality.mbti": "ENTP"})
    if CANDIDATE_PROFILE_ID in {row.get("profile_id") for row in private_results}:
        fail("A private MBTI value affected discovery results.")
    print("PASS: a private MBTI value cannot be used to find the candidate.")

    romance_results = search(viewer, {}, "romance")
    if CANDIDATE_PROFILE_ID not in {row.get("profile_id") for row in romance_results}:
        fail("A private 'Looking for' value incorrectly excluded the candidate in romance mode.")
    print("PASS: undisclosed relationship intent is not treated as incompatibility.")
    if VIEWER_PROFILE_ID in {row.get("profile_id") for row in baseline}:
        fail("Discovery unexpectedly returned the viewer's own profile.")
    print("PASS: discovery excludes the viewer's own profile.")

    expect_rejected(lambda: search(viewer, {"private.secret": "x"}), "unsupported filter keys are rejected.")
    expect_rejected(lambda: search(viewer, {}, "unknown"), "invalid discovery modes are rejected.")
    expect_rejected(lambda: search(viewer, {"basics.age": {"min": 25.5}}), "fractional age bounds are rejected.")
    expect_rejected(lambda: search(viewer, {"basics.age": {"min": 40, "max": 20}}), "reversed age bounds are rejected.")
    print("PASS: authenticated discovery filter HTTP test completed (read-only).")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nCancelled.")
        sys.exit(130)
    except Exception as error:
        print("FAIL: " + str(error))
        sys.exit(1)
