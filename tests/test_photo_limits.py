import unittest
from unittest.mock import patch

import db
from db import MAX_PROFILE_PHOTOS


class ProfilePhotoLimitTests(unittest.TestCase):
    def test_single_upload_is_blocked_without_photo_consent(self):
        with patch("db.st.session_state") as session_state, \
             patch("db.get_my_photo_consent", return_value=False), \
             patch("db.normalize_profile_image") as normalize, \
             patch("db.get_client") as get_client:
            session_state.user.id = "test-user"
            with self.assertRaises(PermissionError):
                db.upload_photo(object())

        normalize.assert_not_called()
        get_client.assert_not_called()

    def test_upload_batch_rejects_more_than_six_before_uploading(self):
        with patch("db.upload_photo") as upload:
            with self.assertRaises(ValueError):
                db.upload_photos([object()] * (MAX_PROFILE_PHOTOS + 1))

        upload.assert_not_called()

    def test_upload_batch_accepts_exactly_six(self):
        files = [object() for _ in range(MAX_PROFILE_PHOTOS)]
        with patch("db.upload_photo", side_effect=[f"path/{i}.jpg" for i in range(6)]) as upload:
            result = db.upload_photos(files)

        self.assertEqual(len(result), MAX_PROFILE_PHOTOS)
        self.assertEqual(upload.call_count, MAX_PROFILE_PHOTOS)

    def test_upload_batch_rolls_back_successful_uploads_after_partial_failure(self):
        files = [object() for _ in range(3)]
        failure = RuntimeError("simulated network failure")

        with patch(
            "db.upload_photo",
            side_effect=["user/first.jpg", "user/second.jpg", failure],
        ) as upload, patch("db._remove_uploaded_photos") as cleanup:
            with self.assertRaisesRegex(RuntimeError, "simulated network failure"):
                db.upload_photos(files)

        self.assertEqual(upload.call_count, 3)
        cleanup.assert_called_once_with(
            ["user/first.jpg", "user/second.jpg"],
            "batch_upload_rollback",
        )

    def test_cleanup_failure_is_logged_and_does_not_escape(self):
        with patch("db.get_client") as get_client, patch("db.logger.exception") as log:
            get_client.return_value.storage.from_.return_value.remove.side_effect = (
                RuntimeError("simulated cleanup failure")
            )

            db._remove_uploaded_photos(["user/photo.jpg"], "test_cleanup")

        log.assert_called_once_with("Photo cleanup failed during %s", "test_cleanup")

    def test_cleanup_with_no_paths_does_not_call_storage_or_log(self):
        with patch("db.get_client") as get_client, patch("db.logger.exception") as log:
            db._remove_uploaded_photos([], "test_empty_cleanup")

        get_client.assert_not_called()
        log.assert_not_called()

    def test_cleanup_failure_does_not_mask_original_batch_upload_error(self):
        files = [object(), object()]
        original_failure = RuntimeError("original upload failure")

        with patch(
            "db.upload_photo",
            side_effect=["user/first.jpg", original_failure],
        ), patch("db.get_client") as get_client, patch("db.logger.exception") as log:
            get_client.return_value.storage.from_.return_value.remove.side_effect = (
                RuntimeError("simulated cleanup failure")
            )

            with self.assertRaisesRegex(RuntimeError, "original upload failure"):
                db.upload_photos(files)

        log.assert_called_once_with(
            "Photo cleanup failed during %s",
            "batch_upload_rollback",
        )

    def test_profile_creation_rejects_more_than_six_and_cleans_uploaded_objects(self):
        photo_paths = [f"user/photo-{i}.jpg" for i in range(MAX_PROFILE_PHOTOS + 1)]
        with patch("db._remove_uploaded_photos") as cleanup, patch("db.get_client") as client:
            with self.assertRaises(ValueError):
                db.save_person({"Name": "Test", "Photos": photo_paths})

        cleanup.assert_called_once_with(photo_paths, "profile_creation_rollback")
        client.assert_not_called()

    def test_storage_photo_limit_error_is_translated_and_cleanup_is_attempted(self):
        class FakeStorageError(Exception):
            status = "500"
            code = "DatabaseError"
            message = "database error, code: 23514"

        with patch("db.st.session_state") as session_state, \
             patch("db.normalize_profile_image", return_value=b"jpeg"), \
             patch("db.get_client") as get_client, \
             patch("db._remove_uploaded_photos") as cleanup:
            session_state.user.id = "test-user"
            get_client.return_value.storage.from_.return_value.upload.side_effect = (
                FakeStorageError("database error, code: 23514")
            )

            with self.assertRaises(db.ProfilePhotoLimitError):
                db.upload_photo(object())

        cleanup.assert_called_once()
        self.assertEqual(cleanup.call_args.args[1], "single_upload_recovery")

    def test_storage_photo_limit_error_supports_status_code_fallback(self):
        class CompatibleStorageError(Exception):
            status_code = 500
            code = "DatabaseError"
            message = "database error, code: 23514"

        self.assertTrue(db._is_storage_photo_limit_error(CompatibleStorageError()))

    def test_unrelated_storage_database_error_is_not_misclassified(self):
        class FakeStorageError(Exception):
            status = "500"
            code = "DatabaseError"
            message = "database connection failed"

        self.assertFalse(db._is_storage_photo_limit_error(FakeStorageError()))


if __name__ == "__main__":
    unittest.main()
