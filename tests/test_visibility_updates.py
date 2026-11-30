import unittest
from unittest.mock import MagicMock, patch

import db


class ProfileVisibilityPersistenceTests(unittest.TestCase):
    def make_client(self):
        client = MagicMock()
        client.rpc.return_value.execute.return_value.data = {
            "basics.city": "public",
            "personality.mbti": "public",
        }
        return client

    def test_sends_only_changed_keys_to_atomic_rpc(self):
        client = self.make_client()
        current = {
            "basics.city": "public",
            "basics.gender": "private",
            "personality.mbti": "private",
        }
        submitted = {
            "basics.city": "public",
            "basics.gender": "private",
            "personality.mbti": "public",
        }

        with patch.object(db, "get_my_visibility", return_value=current), patch.object(
            db, "get_client", return_value=client
        ):
            result = db.save_my_visibility(submitted)

        client.rpc.assert_called_once_with(
            "update_my_visibility",
            {"p_settings": {"personality.mbti": "public"}},
        )
        self.assertEqual(result, client.rpc.return_value.execute.return_value.data)

    def test_unchanged_stale_form_does_not_resubmit_revoked_optional_field(self):
        client = self.make_client()
        # The database already removed the key after consent revocation.
        current = {"basics.city": "private"}
        # A stale form still contains the old optional-field choice.
        submitted = {
            "basics.city": "private",
            "basics.gender": "private",
        }

        with patch.object(db, "get_my_visibility", return_value=current), patch.object(
            db, "get_client", return_value=client
        ):
            result = db.save_my_visibility(submitted)

        client.rpc.assert_not_called()
        self.assertEqual(result, current)

    def test_stale_public_choice_is_sent_for_server_side_consent_check(self):
        client = self.make_client()
        current = {"basics.city": "private"}
        submitted = {
            "basics.city": "private",
            "basics.gender": "public",
        }

        with patch.object(db, "get_my_visibility", return_value=current), patch.object(
            db, "get_client", return_value=client
        ):
            db.save_my_visibility(submitted)

        client.rpc.assert_called_once_with(
            "update_my_visibility",
            {"p_settings": {"basics.gender": "public"}},
        )

    def test_rejects_unknown_field_before_rpc(self):
        client = self.make_client()
        with patch.object(db, "get_my_visibility", return_value={}), patch.object(
            db, "get_client", return_value=client
        ):
            with self.assertRaisesRegex(ValueError, "Unknown profile field ID"):
                db.save_my_visibility({"basics.unknown": "public"})

        client.rpc.assert_not_called()

    def test_rejects_invalid_visibility_before_rpc(self):
        client = self.make_client()
        with patch.object(db, "get_my_visibility", return_value={}), patch.object(
            db, "get_client", return_value=client
        ):
            with self.assertRaises(ValueError):
                db.save_my_visibility({"basics.city": "friends"})

        client.rpc.assert_not_called()

    def test_custom_field_ids_are_validated(self):
        client = self.make_client()
        with patch.object(db, "get_my_visibility", return_value={}), patch.object(
            db, "get_client", return_value=client
        ):
            with self.assertRaisesRegex(ValueError, "Unknown profile field ID"):
                db.save_my_visibility({"custom.invalid/id": "public"})

        client.rpc.assert_not_called()

    def test_valid_custom_field_id_is_accepted(self):
        client = self.make_client()
        with patch.object(db, "get_my_visibility", return_value={}), patch.object(
            db, "get_client", return_value=client
        ):
            db.save_my_visibility({"custom.question_123": "public"})

        client.rpc.assert_called_once_with(
            "update_my_visibility",
            {"p_settings": {"custom.question_123": "public"}},
        )


if __name__ == "__main__":
    unittest.main()
