#!/usr/bin/env python3
"""Test account_can_write-backed RLS using two explicitly supplied test accounts.

The script discovers each profile from the authenticated user's own people row;
it does not pin emails, auth UUIDs, or profile IDs. It creates temporary likes
and blocks only after verifying that the pair has no pre-existing relationship.
All created rows are removed in a finally block and verified absent afterward.

Use disposable test accounts only. The script never asks for or uses a
service-role/secret key and never changes profile values, photos, or account state.
"""
import getpass
import sys
from pathlib import Path

from supabase import create_client

PROJECT_URL = "https://jgxkfuwucshbvfbexrtl.supabase.co"


def fail(message):
    raise RuntimeError(message)


def login(email, password, publishable_key):
    client = create_client(PROJECT_URL, publishable_key)
    response = client.auth.sign_in_with_password(
        {"email": email, "password": password}
    )
    user = getattr(response, "user", None)
    session = getattr(response, "session", None)
    user_id = str(getattr(user, "id", "") or "")
    authenticated_email = str(getattr(user, "email", "") or "").lower()
    if not user_id or authenticated_email != email.lower():
        fail(f"Authenticated identity did not match the supplied email: {email}.")
    if session is None or not getattr(session, "access_token", None):
        fail(f"No authenticated session was returned for {email}.")
    return client, user_id


def rows(client, table, columns, **filters):
    query = client.table(table).select(columns)
    for key, value in filters.items():
        query = query.eq(key, value)
    return query.execute().data or []


def delete_pair(client, table, first_col, first_id, second_col, second_id):
    (
        client.table(table)
        .delete()
        .eq(first_col, first_id)
        .eq(second_col, second_id)
        .execute()
    )


def discover_own_profile(client, user_id, label):
    profiles = rows(client, "people", "id,user_id,visibility", user_id=user_id)
    if len(profiles) != 1:
        fail(
            f"{label}: expected exactly one profile owned by the authenticated "
            f"account, found {len(profiles)}. No test rows were created."
        )
    profile = profiles[0]
    if str(profile.get("user_id")) != user_id:
        fail(f"{label}: profile ownership check failed.")
    return profile


def normalize_ids(values):
    result = set()
    for value in values or []:
        item = next(iter(value.values())) if isinstance(value, dict) else value
        result.add(int(item))
    return result


def main():
    url = input(f"Supabase project URL [{PROJECT_URL}]: ").strip() or PROJECT_URL
    if url.rstrip("/") != PROJECT_URL:
        fail("Safety stop: this script is pinned to the Incluna project.")

    key = getpass.getpass("Supabase publishable key (hidden): ").strip()
    if not key.startswith("sb_publishable_"):
        fail("Use only the publishable key; never use a secret/service_role key.")

    email_a = input("Email of disposable test account A: ").strip().lower()
    email_b = input("Email of disposable test account B: ").strip().lower()
    if not email_a or not email_b or email_a == email_b:
        fail("Provide two different test-account email addresses.")

    password_a = getpass.getpass(f"Password for {email_a} (hidden): ")
    password_b = getpass.getpass(f"Password for {email_b} (hidden): ")
    if not password_a or not password_b:
        fail("Both test-account passwords are required.")

    # Authenticate and verify both identities before any database mutation.
    client_a, user_a = login(email_a, password_a, key)
    client_b, user_b = login(email_b, password_b, key)
    if user_a == user_b:
        fail("Both logins resolved to the same auth user.")

    profile_a = discover_own_profile(client_a, user_a, "Account A")
    profile_b = discover_own_profile(client_b, user_b, "Account B")
    profile_a_id = int(profile_a["id"])
    profile_b_id = int(profile_b["id"])
    if profile_a_id == profile_b_id:
        fail("Both accounts resolved to the same profile.")

    # Confirm the account-write RPC before exercising table policies.
    if client_a.rpc("account_can_write").execute().data is not True:
        fail("Account A is not currently allowed to write.")
    if client_b.rpc("account_can_write").execute().data is not True:
        fail("Account B is not currently allowed to write.")
    print("PASS: both accounts authenticated and resolved to their own profiles.")
    print("PASS: account_can_write returns true for both test accounts.")

    relationship_specs = (
        ("likes", "from_id", "to_id"),
        ("blocks", "blocker_id", "blocked_id"),
    )
    for table, first_col, second_col in relationship_specs:
        for source_id, target_id in (
            (profile_a_id, profile_b_id),
            (profile_b_id, profile_a_id),
        ):
            existing = rows(
                client_a,
                table,
                f"{first_col},{second_col}",
                **{first_col: source_id, second_col: target_id},
            )
            if existing:
                fail(
                    f"Safety stop: pre-existing {table} relationship found "
                    "for this pair. No test rows were created."
                )

    # Owner UPDATE uses the same value; it must not change profile content.
    updated = (
        client_a.table("people")
        .update({"visibility": profile_a.get("visibility") or {}})
        .eq("id", profile_a_id)
        .eq("user_id", user_a)
        .select("id")
        .execute()
        .data
        or []
    )
    if len(updated) != 1:
        fail("Owner same-value UPDATE was not authorized.")
    print("PASS: owner UPDATE policy is active.")

    # Cross-account SELECT must not expose the other account's profile.
    if rows(
        client_a, "people", "id", id=profile_b_id, user_id=user_b
    ):
        fail("CRITICAL: cross-account SELECT exposed the other profile.")
    print("PASS: cross-account SELECT is denied.")

    # A foreign account must not forge a like as the other account.
    forged_created = False
    try:
        result = (
            client_b.table("likes")
            .insert({"from_id": profile_a_id, "to_id": profile_b_id})
            .select("from_id,to_id")
            .execute()
            .data
            or []
        )
        forged_created = bool(result)
    except Exception:
        # An RLS rejection is the expected result.
        forged_created = False
    finally:
        # If a regression allowed the insert, remove it using account A.
        delete_pair(
            client_a, "likes", "from_id", profile_a_id, "to_id", profile_b_id
        )
    if forged_created:
        fail("CRITICAL: cross-account INSERT into likes was accepted.")
    print("PASS: forged cross-account INSERT is denied.")

    created_like = False
    created_block = False
    cleanup_errors = []
    try:
        like_result = (
            client_a.table("likes")
            .insert({"from_id": profile_a_id, "to_id": profile_b_id})
            .select("from_id,to_id")
            .execute()
            .data
            or []
        )
        if len(like_result) != 1:
            fail("Owner INSERT into likes was not authorized.")
        created_like = True
        print("PASS: owner INSERT into likes is authorized.")

        block_result = (
            client_a.table("blocks")
            .insert({"blocker_id": profile_a_id, "blocked_id": profile_b_id})
            .select("blocker_id,blocked_id")
            .execute()
            .data
            or []
        )
        if len(block_result) != 1:
            fail("Owner INSERT into blocks was not authorized.")
        created_block = True
        print("PASS: owner INSERT into blocks is authorized.")

        hidden_a = normalize_ids(client_a.rpc("hidden_ids").execute().data)
        hidden_b = normalize_ids(client_b.rpc("hidden_ids").execute().data)
        if profile_b_id not in hidden_a or profile_a_id not in hidden_b:
            fail("hidden_ids did not return both sides of the block.")
        print("PASS: hidden_ids hides the blocked profile from both accounts.")

    finally:
        # Attempt cleanup even if one deletion fails.
        if created_block:
            try:
                delete_pair(
                    client_a, "blocks", "blocker_id", profile_a_id,
                    "blocked_id", profile_b_id
                )
            except Exception as error:
                cleanup_errors.append(f"block cleanup failed: {error}")
        if created_like:
            try:
                delete_pair(
                    client_a, "likes", "from_id", profile_a_id,
                    "to_id", profile_b_id
                )
            except Exception as error:
                cleanup_errors.append(f"like cleanup failed: {error}")

        # Defensive cleanup of the exact test pair in both directions.
        for table, first_col, second_col in relationship_specs:
            for source_id, target_id, owner_client in (
                (profile_a_id, profile_b_id, client_a),
                (profile_b_id, profile_a_id, client_b),
            ):
                try:
                    delete_pair(
                        owner_client, table, first_col, source_id,
                        second_col, target_id
                    )
                except Exception as error:
                    cleanup_errors.append(f"{table} final cleanup failed: {error}")

    if cleanup_errors:
        fail(
            "CRITICAL: temporary test data may remain; inspect the pair "
            "before continuing. " + "; ".join(cleanup_errors)
        )

    for table, first_col, second_col in relationship_specs:
        for source_id, target_id in (
            (profile_a_id, profile_b_id),
            (profile_b_id, profile_a_id),
        ):
            remaining = rows(
                client_a,
                table,
                f"{first_col},{second_col}",
                **{first_col: source_id, second_col: target_id},
            )
            if remaining:
                fail(
                    f"CRITICAL: temporary {table} row remains for the test pair."
                )

    print("PASS: all temporary likes and blocks were removed and verified.")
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
