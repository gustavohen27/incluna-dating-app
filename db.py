import streamlit as st
import uuid
import logging
from image_validation import normalize_profile_image
from supabase import create_client

BUCKET = "photos"
MAX_PROFILE_PHOTOS = 6
logger = logging.getLogger(__name__)


class ProfilePhotoLimitError(ValueError):
    """The backend rejected an upload because the account reached its photo limit."""


def _is_storage_photo_limit_error(error):
    """Recognize only the known Storage wrapper for PostgreSQL check violation."""
    status_code = getattr(error, "status_code", None)
    error_code = getattr(error, "code", None)
    message = str(getattr(error, "message", error))
    return (
        status_code in (500, "500")
        and error_code == "DatabaseError"
        and "23514" in message
    )


def _remove_uploaded_photos(paths, stage):
    """Best-effort rollback that records cleanup failures for later investigation."""
    if not paths:
        return
    try:
        get_client().storage.from_(BUCKET).remove(list(paths))
    except Exception:
        logger.exception("Photo cleanup failed during %s", stage)


def upload_photo(uploaded_file):
    """Upload one normalized image into the signed-in user's Storage folder."""
    user_id = st.session_state.user.id
    normalized_image = normalize_profile_image(uploaded_file)
    path = f"{user_id}/{uuid.uuid4().hex}.jpg"
    try:
        get_client().storage.from_(BUCKET).upload(
            path, normalized_image, {"content-type": "image/jpeg"}
        )
    except Exception as error:
        # The server may have stored the object even if the client lost the response.
        _remove_uploaded_photos([path], "single_upload_recovery")
        if _is_storage_photo_limit_error(error):
            raise ProfilePhotoLimitError(
                f"A profile can have at most {MAX_PROFILE_PHOTOS} photos"
            ) from error
        raise
    return path


def upload_photos(uploaded_files):
    """Upload up to the backend-enforced maximum and roll back partial batches."""
    uploaded_files = list(uploaded_files or [])
    if len(uploaded_files) > MAX_PROFILE_PHOTOS:
        raise ValueError(f"A profile can have at most {MAX_PROFILE_PHOTOS} photos")

    paths = []
    try:
        for uploaded_file in uploaded_files:
            paths.append(upload_photo(uploaded_file))
    except Exception:
        _remove_uploaded_photos(paths, "batch_upload_rollback")
        raise
    return paths


def photo_urls(paths, expires_in=300):
    """Create short-lived URLs for paths the current user is allowed to read."""
    if not paths:
        return []
    items = get_client().storage.from_(BUCKET).create_signed_urls(
        list(paths), expires_in
    )
    base = st.secrets["SUPABASE_URL"].rstrip("/") + "/storage/v1"
    urls = []
    for item in items:
        url = item.get("signedURL") or item.get("signedUrl")
        if url:
            urls.append(base + url if url.startswith("/") else url)
    return urls


def get_my_photos(profile_id):
    """Return photo metadata for the signed-in user's own profile only."""
    return (
        get_client().table("profile_photos")
        .select("id, path, is_public, position")
        .eq("profile_id", int(profile_id))
        .order("position")
        .execute()
        .data
        or []
    )


def set_my_photo_visibility(profile_id, photo_id, is_public):
    """Change publication only for a photo belonging to the signed-in user."""
    if not isinstance(is_public, bool):
        raise ValueError("is_public must be a boolean")

    rows = (
        get_client().table("profile_photos")
        .update({"is_public": is_public})
        .eq("id", int(photo_id))
        .eq("profile_id", int(profile_id))
        .select("id, is_public")
        .execute()
        .data
        or []
    )
    if not rows:
        raise PermissionError("Photo not found or not owned by this account")
    return rows[0]
