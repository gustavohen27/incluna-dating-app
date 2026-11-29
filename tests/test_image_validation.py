import io
import unittest

from PIL import Image

from image_validation import (
    MAX_UPLOAD_BYTES,
    PhotoValidationError,
    normalize_profile_image,
)


class UploadedFile:
    def __init__(self, data, name="upload.bin", content_type="application/octet-stream"):
        self._data = data
        self.name = name
        self.type = content_type

    def getvalue(self):
        return self._data


def make_image(fmt="PNG", size=(200, 100), color="red"):
    output = io.BytesIO()
    Image.new("RGB", size, color).save(output, format=fmt)
    return output.getvalue()


class ProfileImageValidationTests(unittest.TestCase):
    def test_valid_png_is_normalized_to_bounded_jpeg(self):
        result = normalize_profile_image(
            UploadedFile(make_image(), name="not-an-image.txt")
        )
        with Image.open(io.BytesIO(result)) as image:
            self.assertEqual(image.format, "JPEG")
            self.assertEqual(image.size, (200, 100))
            self.assertLessEqual(len(result), MAX_UPLOAD_BYTES)

    def test_large_valid_image_is_resized(self):
        result = normalize_profile_image(
            UploadedFile(make_image(size=(2000, 1000)))
        )
        with Image.open(io.BytesIO(result)) as image:
            self.assertEqual(image.size, (1080, 540))

    def test_rejects_file_over_byte_limit_before_decode(self):
        with self.assertRaises(PhotoValidationError):
            normalize_profile_image(UploadedFile(b"x" * (MAX_UPLOAD_BYTES + 1)))

    def test_rejects_corrupt_image(self):
        with self.assertRaises(PhotoValidationError):
            normalize_profile_image(UploadedFile(b"not a real image"))

    def test_rejects_unsupported_format_even_if_filename_claims_jpeg(self):
        gif = make_image("GIF")
        with self.assertRaises(PhotoValidationError):
            normalize_profile_image(
                UploadedFile(gif, name="photo.jpg", content_type="image/jpeg")
            )

    def test_rejects_excessive_pixel_count_before_full_decode(self):
        oversized = make_image(size=(5000, 5000))
        with self.assertRaises(PhotoValidationError):
            normalize_profile_image(UploadedFile(oversized))


if __name__ == "__main__":
    unittest.main()
