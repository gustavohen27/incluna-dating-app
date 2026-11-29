import unittest
from unittest.mock import patch

import db
from db import MAX_PROFILE_PHOTOS


class ProfilePhotoLimitTests(unittest.TestCase):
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

    def test_profile_creation_rejects_more_than_six_and_cleans_uploaded_objects(self):
        photo_paths = [f"user/photo-{i}.jpg" for i in range(MAX_PROFILE_PHOTOS + 1)]
        with patch("db._remove_uploaded_photos") as cleanup, patch("db.get_client") as client:
            with self.assertRaises(ValueError):
                db.save_person({"Name": "Test", "Photos": photo_paths})

        cleanup.assert_called_once_with(photo_paths, "profile_creation_rollback")
        client.assert_not_called()


if __name__ == "__main__":
    unittest.main()
