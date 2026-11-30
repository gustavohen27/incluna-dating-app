#!/usr/bin/env python3
"""Exercise account_can_write-backed RLS policies with two existing test users.

The script creates only temporary likes/blocks between profile 90 and profile 89,
then removes them in a finally block. It performs a same-value UPDATE on profile
90 and a denied cross-account UPDATE/INSERT probe. It does not touch photos,
Storage objects, profile data values, or account state.

Credentials are requested locally with getpass; no service-role key is used.
"""
import getpass
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from supabase import create_client

PROJECT_URL = "https://jgxkfuwucshbvfbexrtl.supabase.co"
A_EMAIL = "capislocooficial@gmail.com"
A_USER_ID = "e49bb209-43a3-4dba-9457-bd0f579f1e3c"
A_PROFILE_ID = 90
B_EMAIL = "teste7@gmail.com"
B_USER_ID = "db7d3a1d-2961-4828-a925-846de0936a6a"
B_PROFILE_ID = 89


def fail(message):
    raise RuntimeError(message)


def login(email, user_id, password, publishable_key):
    client = create_client(PROJECT_URL, publishable_key)
    response = client.auth.sign_in_with_password({"email": email, "password": password})
    user = getattr(response, "user", None)
    session = getattr(response, "session", None)
    if (
        user is None
        or str(getattr(user, "id", "")) != user_id
        or str(getattr(user, "email", "")).lower() != email
        or session is None
        or not getattr(session, "access_token", None)
    ):
        fail(f"Authenticated identity did not match the pinned account {email}.")
    return client


def rows(client, table, columns, **filters):
    query = client.table(table).select(columns)
    for key, value in filters.items():
        query = query.eq(key, value)
    return query.execute().data or []


def delete_pair(client, table, first_col, first_id, second_col, second_id):
    client.table(table).delete().eq(first_col, first_id).eq(second_col, second_id).execute()


def main():
    url = input(f"Supabase project URL [{PROJECT_URL}]: ").strip() or PROJECT_URL
    if url.rstrip("/") != PROJECT_URL:
        fail("Safety stop: this script is pinned to the Incluna production project.")
    key = getpass.getpass("Supabase publishable key (hidden): ").strip()
    if not key.startswith("sb_publishable_"):
        fail("Use the publishable key only; never use a secret/service_role key.")

    a_password = getpass.getpass(f"Password for {A_EMAIL} (hidden): ")
    b_password = getpass.getpass(f"Password for {B_EMAIL} (hidden): ")
    if not a_password or not b_password:
        fail("Both existing test-account passwords are required.")

    a = login(A_EMAIL, A_USER_ID, a_password, key)
    b = login(B_EMAIL, B_USER_ID, b_password, key)

    own_a = rows(a, "people", "id, user_id, visibility", id=A_PROFILE_ID, user_id=A_USER_ID)
    own_b = rows(b, "people", "id, user_id, visibility", id=B_PROFILE_ID, user_id=B_USER_ID)
    if len(own_a) != 1 or len(own_b) != 1:
        fail("One of the pinned test profiles is missing or no longer belongs to its expected account.")

    for table, first_col, second_col in (
        ("likes", "from_id", "to_id"),
        ("blocks", "blocker_id", "blocked_id"),
    ):
        existing = rows(a, table, f"{first_col}, {second_col}", **{
            first_col: A_PROFILE_ID, second_col: B_PROFILE_ID
        })
        if existing:
            fail(f"Safety stop: a pre-existing {table} row exists for the test pair.")
        reverse = rows(a, table, f"{first_col}, {second_col}", **{
            first_col: B_PROFILE_ID, second_col: A_PROFILE_ID
        })
        if reverse:
            fail(f"Safety stop: a pre-existing reverse {table} row exists for the test pair.")

    # Snapshot the target's visibility and prove the owner can execute the
    # UPDATE policy without changing any value.
    original_visibility = own_a[0].get("visibility") or {}
    same_value_update = (
        a.table("people").update({"visibility": original_visibility})
        .eq("id", A_PROFILE_ID).eq("user_id", A_USER_ID)
        .select("id").execute().data or []
    )
    if len(same_value_update) != 1:
        fail("The owner same-value UPDATE was not authorized.")
    print("PASS: owner UPDATE policy on people works through account_can_write.")

    # Cross-account SELECT/UPDATE must not reveal or modify profile 89.
    if rows(a, "people", "id", id=B_PROFILE_ID, user_id=B_USER_ID):
        fail("CRITICAL: cross-account SELECT exposed profile 89.")
    cross_update = (
        a.table("people").update({"visibility": own_b[0].get("visibility") or {}})
        .eq("id", B_PROFILE_ID).eq("user_id", B_USER_ID)
        .select("id").execute().data or []
    )
    if cross_update:
        fail("CRITICAL: cross-account UPDATE modified profile 89.")
    print("PASS: cross-account SELECT and UPDATE are denied.")

    # An attempted forged like from profile 90 by account B must fail.
    forged_like_created = False
    try:
        forged = (
            b.table("likes").insert({"from_id": A_PROFILE_ID, "to_id": B_PROFILE_ID})
            .select("from_id, to_id").execute().data or []
        )
        forged_like_created = bool(forged)
    except Exception:
        forged_like_created = False
    finally:
        # If a policy regression allowed the insert, remove it as the actual owner.
        delete_pair(a, "likes", "from_id", A_PROFILE_ID, "to_id", B_PROFILE_ID)
    if forged_like_created:
        fail("CRITICAL: cross-account INSERT into likes was unexpectedly accepted.")
    print("PASS: cross-account INSERT into likes is denied.")

    created_like = False
    created_block = False
    try:
        like_rows = (
            a.table("likes").insert({"from_id": A_PROFILE_ID, "to_id": B_PROFILE_ID})
            .select("from_id, to_id").execute().data or []
        )
        if len(like_rows) != 1:
            fail("Owner could not create the temporary like row.")
        created_like = True
        print("PASS: owner INSERT into likes is authorized.")

        block_rows = (
            a.table("blocks").insert({"blocker_id": A_PROFILE_ID, "blocked_id": B_PROFILE_ID})
            .select("blocker_id, blocked_id").execute().data or []
        )
        if len(block_rows) != 1:
            fail("Owner could not create the temporary block row.")
        created_block = True
        print("PASS: owner INSERT into blocks is authorized.")

        def normalize_ids(values):
            result = set()
            for value in values or []:
                item = next(iter(value.values())) if isinstance(value, dict) else value
                result.add(int(item))
            return result

        hidden_a = normalize_ids(a.rpc("hidden_ids").execute().data)
        hidden_b = normalize_ids(b.rpc("hidden_ids").execute().data)
        if B_PROFILE_ID not in hidden_a or A_PROFILE_ID not in hidden_b:
            fail("hidden_ids did not return the outgoing and incoming block IDs.")
        print("PASS: hidden_ids returns both outgoing and incoming block relationships.")

    finally:
        cleanup_errors = []
        if created_block:
            try:
                delete_pair(a, "blocks", "blocker_id", A_PROFILE_ID, "blocked_id", B_PROFILE_ID)
            except Exception as error:
                cleanup_errors.append(f"block cleanup failed: {error}")
        if created_like:
            try:
                delete_pair(a, "likes", "from_id", A_PROFILE_ID, "to_id", B_PROFILE_ID)
            except Exception as error:
                cleanup_errors.append(f"like cleanup failed: {error}")
        # Remove possible forged data regardless of whether the insert returned.
        for table, first_col, second_col in (
            ("blocks", "blocker_id", "blocked_id"),
            ("likes", "from_id", "to_id"),
        ):
            try:
                delete_pair(a, table, first_col, A_PROFILE_ID, second_col, B_PROFILE_ID)
                delete_pair(b, table, first_col, B_PROFILE_ID, second_col, A_PROFILE_ID)
            except Exception as error:
                cleanup_errors.append(f"{table} final cleanup failed: {error}")
        if cleanup_errors:
            fail("CRITICAL: temporary row cleanup needs attention: " + "; ".join(cleanup_errors))

    remaining_likes = rows(a, "likes", "from_id, to_id", from_id=A_PROFILE_ID, to_id=B_PROFILE_ID)
    remaining_blocks = rows(a, "blocks", "blocker_id, blocked_id", blocker_id=A_PROFILE_ID, blocked_id=B_PROFILE_ID)
    if remaining_likes or remaining_blocks:
        fail("CRITICAL: temporary test rows remain after cleanup.")

    print("PASS: all temporary likes and blocks were removed.")
    print("No profile values, photos, Storage objects, or account states were changed.")
    print("ALL EXISTING-ACCOUNT RLS TESTS PASSED.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nCancelled.")
        sys.exit(130)
    except Exception as error:
        print(f"FAIL: {type(error).__name__}: {error}", file=sys.stderr)
        sys.exit(1)
