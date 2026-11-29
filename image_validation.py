"""Strict validation and normalization for user-uploaded profile images."""
import io
import warnings

from PIL import Image, ImageOps, UnidentifiedImageError

MAX_UPLOAD_BYTES = 2 * 1024 * 1024
MAX_IMAGE_PIXELS = 20_000_000
MAX_IMAGE_DIMENSION = 12_000
MAX_OUTPUT_BYTES = 2 * 1024 * 1024
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}


class PhotoValidationError(ValueError):
    """The uploaded file is not a safe, supported profile image."""


def normalize_profile_image(uploaded_file):
    """Return bounded JPEG bytes after validating the original image.

    The uploaded MIME type and filename are deliberately ignored: Pillow's
    decoded format is the authority. The byte limit is checked before decoding,
    and dimensions are checked before full pixel loading.
    """
    try:
        raw = uploaded_file.getvalue()
    except AttributeError:
        try:
            uploaded_file.seek(0)
            raw = uploaded_file.read(MAX_UPLOAD_BYTES + 1)
        except Exception as exc:
            raise PhotoValidationError("Could not read uploaded image") from exc

    if not isinstance(raw, (bytes, bytearray)) or not raw:
        raise PhotoValidationError("Image is empty or invalid")
    if len(raw) > MAX_UPLOAD_BYTES:
        raise PhotoValidationError("Image exceeds the 2 MB upload limit")

    raw = bytes(raw)
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(raw)) as probe:
                if probe.format not in ALLOWED_FORMATS:
                    raise PhotoValidationError("Unsupported image format")
                width, height = probe.size
                if width <= 0 or height <= 0:
                    raise PhotoValidationError("Invalid image dimensions")
                if width > MAX_IMAGE_DIMENSION or height > MAX_IMAGE_DIMENSION:
                    raise PhotoValidationError("Image dimensions are too large")
                if width * height > MAX_IMAGE_PIXELS:
                    raise PhotoValidationError("Image contains too many pixels")
                if getattr(probe, "n_frames", 1) != 1:
                    raise PhotoValidationError("Animated images are not supported")
                probe.verify()

            with Image.open(io.BytesIO(raw)) as source:
                if source.format not in ALLOWED_FORMATS:
                    raise PhotoValidationError("Unsupported image format")
                width, height = source.size
                if width * height > MAX_IMAGE_PIXELS:
                    raise PhotoValidationError("Image contains too many pixels")
                source.load()
                image = ImageOps.exif_transpose(source).convert("RGB")
                image.thumbnail((1080, 1080))
                output = io.BytesIO()
                image.save(output, format="JPEG", quality=85, optimize=True)
                normalized = output.getvalue()
    except PhotoValidationError:
        raise
    except (
        UnidentifiedImageError,
        OSError,
        SyntaxError,
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
    ) as exc:
        raise PhotoValidationError("Image is corrupt or unsafe to decode") from exc

    if len(normalized) > MAX_OUTPUT_BYTES:
        raise PhotoValidationError("Processed image exceeds the storage limit")
    return normalized
