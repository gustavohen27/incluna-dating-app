import unittest
from unittest.mock import MagicMock, patch

import db


class ProfileConsentPersistenceTests(unittest.TestCase):
    def make_client(self):
        client = MagicMock()
        people_table = MagicMock()
        people_table.insert.return_value.select.return_value.execute.return_value.data = [
            {"id": 321}
        ]
        client.table.return_value = people_table
        client.rpc.return_value.execute.return_value = None
        return client, people_table

    def test_reads_latest_photo_consent_through_rpc(self):
        client, _ = self.make_client()
        client.rpc.return_value.execute.return_value.data = True
        with patch.object(db, "get_client", return_value=client):
            self.assertTrue(db.get_my_photo_consent())
        client.rpc.assert_called_once_with("has_active_photo_consent")

    def test_grants_photo_consent_with_independent_policy_version(self):
        client, _ = self.make_client()
        with patch.object(db, "get_client", return_value=client):
            db.set_my_photo_consent(True, "2026-11-photo-1")
        client.rpc.assert_called_once_with(
            "record_profile_consent",
            {
                "p_consent_type": "photos",
                "p_granted": True,
                "p_version": "2026-11-photo-1",
            },
        )

    def test_revokes_photo_consent_without_policy_version(self):
        client, _ = self.make_client()
        with patch.object(db, "get_client", return_value=client):
            db.set_my_photo_consent(False)
        client.rpc.assert_called_once_with(
            "record_profile_consent",
            {
                "p_consent_type": "photos",
                "p_granted": False,
                "p_version": None,
            },
        )

    def test_photo_consent_grant_requires_version(self):
        client, _ = self.make_client()
        with patch.object(db, "get_client", return_value=client):
            with self.assertRaises(ValueError):
                db.set_my_photo_consent(True, None)
        client.rpc.assert_not_called()

    def test_records_each_optional_consent_independently(self):
        client, _ = self.make_client()
        with patch.object(db, "get_client", return_value=client):
            profile_id = db.save_person(
                {"Name": "Test", "Gender": "woman"},
                consents={
                    "gender": True,
                    "interested_in": False,
                    "religion": False,
                },
                consent_version="2026-11-draft-5",
            )

        self.assertEqual(profile_id, 321)
        calls = {
            item.args[1]["p_consent_type"]: item.args[1]
            for item in client.rpc.call_args_list
        }
        self.assertEqual(set(calls), {"gender", "interested_in", "religion"})
        self.assertTrue(calls["gender"]["p_granted"])
        self.assertEqual(calls["gender"]["p_version"], "2026-11-draft-5")
        for category in ("interested_in", "religion"):
            self.assertFalse(calls[category]["p_granted"])
            self.assertIsNone(calls[category]["p_version"])

    def test_rejects_unknown_consent_category_before_database_write(self):
        client, people_table = self.make_client()
        with patch.object(db, "get_client", return_value=client):
            with self.assertRaises(ValueError):
                db.save_person(
                    {"Name": "Test"},
                    consents={"sexual_orientation": True},
                    consent_version="v1",
                )

        people_table.insert.assert_not_called()
        client.rpc.assert_not_called()

    def test_unconsented_optional_values_are_removed_before_profile_insert(self):
        client, people_table = self.make_client()
        with patch.object(db, "get_client", return_value=client):
            db.save_person(
                {
                    "Name": "Test",
                    "Gender": "woman",
                    "Interested in": "man",
                    "Religion": "Agnostic",
                },
                consents={
                    "gender": False,
                    "interested_in": True,
                    "religion": False,
                },
                consent_version="v1",
            )

        inserted_data = people_table.insert.call_args.args[0]["data"]
        self.assertNotIn("Gender", inserted_data)
        self.assertEqual(inserted_data["Interested in"], "man")
        self.assertNotIn("Religion", inserted_data)

    def test_grant_requires_a_real_value_before_database_write(self):
        client, people_table = self.make_client()
        with patch.object(db, "get_client", return_value=client):
            with self.assertRaisesRegex(ValueError, "valid gender value"):
                db.save_person(
                    {"Name": "Test", "Gender": "Don't know"},
                    consents={"gender": True},
                    consent_version="v1",
                )

        people_table.insert.assert_not_called()
        client.rpc.assert_not_called()

    def test_validation_failure_removes_preuploaded_photos(self):
        client, people_table = self.make_client()
        with patch.object(db, "get_client", return_value=client), patch.object(
            db, "_remove_uploaded_photos"
        ) as remove_photos:
            with self.assertRaises(ValueError):
                db.save_person(
                    {"Name": "Test", "Photos": ["user/photo.jpg"]},
                    consents={"unknown": True},
                    consent_version="v1",
                )

        remove_photos.assert_called_once_with(
            ["user/photo.jpg"], "profile_consent_validation_rollback"
        )
        people_table.insert.assert_not_called()

    def test_rpc_failure_triggers_compensating_consent_and_profile_rollback(self):
        client, people_table = self.make_client()
        client.rpc.side_effect = [
            MagicMock(), RuntimeError("simulated RPC failure"), MagicMock(), MagicMock(),
        ]
        with patch.object(db, "get_client", return_value=client), patch.object(
            db, "_remove_uploaded_photos"
        ) as remove_photos:
            with self.assertRaisesRegex(RuntimeError, "simulated RPC failure"):
                db.save_person(
                    {"Name": "Test", "Gender": "woman"},
                    consents={"gender": True},
                    consent_version="v1",
                )

        self.assertEqual(client.rpc.call_count, 4)
        rollback_calls = client.rpc.call_args_list[2:]
        self.assertEqual(
            [item.args[1]["p_consent_type"] for item in rollback_calls],
            ["gender", "interested_in"],
        )
        self.assertTrue(all(
            item.args[1]["p_granted"] is False for item in rollback_calls
        ))
        people_table.delete.assert_called_once()
        remove_photos.assert_called_once()


if __name__ == "__main__":
    unittest.main()
