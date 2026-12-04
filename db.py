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
    """Recognize the Storage wrapper for the photo-limit check violation."""
    # storage3.exceptions.StorageApiError exposes the HTTP status as "status".
    # Keep status_code as a fallback for compatible SDK/error implementations.
    status = getattr(error, "status", None)
    if status is None:
        status = getattr(error, "status_code", None)
    error_code = getattr(error, "code", None)
    message = str(getattr(error, "message", error))
    return (
        status in (500, "500")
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
    if not get_my_photo_consent():
        raise PermissionError("Active photo consent is required before upload")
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


def _require_active_photo_session():
    """Check the live Auth session before returning any photo bytes."""
    active = get_client().rpc("session_is_active").execute().data
    if active is not True:
        raise PermissionError("An active authenticated session is required")


def _download_photo_bytes(path):
    """Download one photo through the authenticated Storage client and RLS."""
    if not isinstance(path, str) or not path:
        raise ValueError("A valid photo path is required")
    data = get_client().storage.from_(BUCKET).download(path)
    if not isinstance(data, (bytes, bytearray)):
        raise RuntimeError("Storage returned an unexpected photo payload")
    return bytes(data)


def get_my_photo_images(paths):
    """Return bytes for the signed-in user's own photos, without bearer URLs."""
    if not paths:
        return []
    _require_active_photo_session()
    user_id = str(st.session_state.user.id)
    images = []
    for path in paths:
        if not isinstance(path, str) or not path.startswith(user_id + "/"):
            raise PermissionError("Photo does not belong to the signed-in account")
        images.append(_download_photo_bytes(path))
    return images


def get_public_photo_images(paths):
    """Recheck live photo visibility before downloading each discovery image."""
    if not paths:
        return []
    _require_active_photo_session()
    images = []
    for path in paths:
        if not isinstance(path, str) or not path:
            continue
        allowed = get_client().rpc(
            "can_view_profile_photo", {"object_name": path}
        ).execute().data
        if allowed is not True:
            continue
        images.append(_download_photo_bytes(path))
    return images



def get_my_photo_consent():
    """Return the current user's latest photo-consent decision."""
    return bool(get_client().rpc("has_active_photo_consent").execute().data)


def set_my_photo_consent(granted, version=None):
    """Record or revoke photo consent; revocation privatizes every profile photo."""
    if not isinstance(granted, bool):
        raise ValueError("Photo consent decision must be boolean")
    if granted and (not isinstance(version, str) or not version.strip()):
        raise ValueError("A photo-consent policy version is required")
    return get_client().rpc(
        "record_profile_consent",
        {
            "p_consent_type": "photos",
            "p_granted": granted,
            "p_version": version if granted else None,
        },
    ).execute()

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

def get_my_profile():
    rows = (
        get_client().table("people").select("id, data")
        .eq("user_id", st.session_state.user.id).execute().data
    )
    if rows:
        return str(rows[0]["id"]), rows[0]["data"]
    return None, None


def get_my_visibility():
    """Read only the signed-in user's visibility settings."""
    rows = (
        get_client().table("people").select("visibility")
        .eq("user_id", st.session_state.user.id).execute().data
    )
    if not rows or not isinstance(rows[0].get("visibility"), dict):
        return {}
    return rows[0]["visibility"]


def save_my_visibility(settings):
    """Apply only changed visibility keys through the atomic database RPC."""
    import re
    from profile_schema import FIELD_IDS, validate_visibility

    if not isinstance(settings, dict):
        raise ValueError("Visibility settings must be an object")

    allowed_ids = set(FIELD_IDS.values())
    current = get_my_visibility()
    changes = {}

    for field_id, value in settings.items():
        is_known = field_id in allowed_ids
        is_custom = isinstance(field_id, str) and re.fullmatch(
            r"custom\.[A-Za-z0-9_-]+", field_id
        )
        if not is_known and not is_custom:
            raise ValueError(f"Unknown profile field ID: {field_id}")

        validated_value = validate_visibility(value)
        # Missing visibility keys have the same effective default as private.
        # This also avoids resubmitting unchanged values from a stale UI form.
        if current.get(field_id, "private") != validated_value:
            changes[field_id] = validated_value

    if not changes:
        return current

    response = get_client().rpc(
        "update_my_visibility",
        {"p_settings": changes},
    ).execute()

    if isinstance(response.data, dict):
        return response.data
    return {**current, **changes}

def get_relations(me_id):
    likes = load_likes()
    mine = set(likes.get(str(me_id), []))
    received = {uid for uid, targets in likes.items() if str(me_id) in targets}
    # matches = curtidas nos dois sentidos; pending = curtiram você, você ainda não
    return mine & received, received - mine

def delete_my_account(confirmation):
    """Request complete account deletion through the authenticated Edge Function."""
    if not isinstance(confirmation, str) or confirmation.strip().lower() not in {
        "delete", "excluir"
    }:
        raise ValueError("A valid account-deletion confirmation is required")

    session = get_client().auth.get_session()
    if session is None or not getattr(session, "access_token", None):
        raise PermissionError("No active authenticated session")

    result = get_client().functions.invoke(
        "delete-account",
        {
            "headers": {
                "Authorization": f"Bearer {session.access_token}",
            },
            "body": {"confirmation": confirmation.strip()},
        },
    )

    # The Edge Function has confirmed Auth deletion. Discard the local client
    # and user state; do not attempt a second network sign-out for a deleted user.
    st.session_state.pop("user", None)
    st.session_state.pop("client", None)
    return result

def get_client():
    if "client" not in st.session_state:
        publishable_key = st.secrets["SUPABASE_PUBLISHABLE_KEY"]
        if not publishable_key.startswith("sb_publishable_"):
            raise ValueError(
                "SUPABASE_PUBLISHABLE_KEY must be a Supabase publishable key "
                "(sb_publishable_...). Do not use a secret/service_role key."
            )
        st.session_state.client = create_client(
            st.secrets["SUPABASE_URL"], publishable_key
        )
    return st.session_state.client

def validate_session():
    """Revalidate the cached login against the Supabase Auth session."""
    if "user" not in st.session_state:
        return False

    session = get_client().auth.get_session()
    if session is None or getattr(session, "user", None) is None:
        st.session_state.pop("user", None)
        st.session_state.pop("client", None)
        return False

    # get_session() checks expiry and refreshes only when necessary.
    st.session_state.user = session.user
    return True


def sign_up(email, password, invite_code, *, adult_declaration,
            terms_accepted, privacy_accepted, terms_version, privacy_version):
    """Create an account with the required signup declarations in Auth metadata.

    The database consent ledger will independently validate and record these
    declarations; user metadata is not used for authorization decisions.
    """
    if not all((adult_declaration, terms_accepted, privacy_accepted)):
        raise ValueError("Required signup declarations are missing")
    if not isinstance(terms_version, str) or not terms_version.strip():
        raise ValueError("A terms version is required")
    if not isinstance(privacy_version, str) or not privacy_version.strip():
        raise ValueError("A privacy version is required")

    return get_client().auth.sign_up({
        "email": email,
        "password": password,
        "options": {
            "data": {
                "invite_code": invite_code,
                "adult_declaration": True,
                "terms_accepted": True,
                "privacy_accepted": True,
                "terms_version": terms_version,
                "privacy_version": privacy_version,
            }
        },
    })

def sign_in(email, password):
    response = get_client().auth.sign_in_with_password(
        {"email": email, "password": password}
    )
    st.session_state.user = response.user

def sign_out():
    get_client().auth.sign_out()
    st.session_state.pop("user", None)
    st.session_state.pop("client", None)

def load_registered():
    """LEGACY: reads complete profiles; do not use for other users."""
    rows = get_client().table("people").select("id, data").execute().data
    return {str(r["id"]): r["data"] for r in rows}

def discover_profiles():
    """Return only the public profile projection produced by the database RPC."""
    rows = get_client().rpc("discover_profiles").execute().data or []
    profiles = {}
    for row in rows:
        profile_id = row.get("profile_id")
        public_data = row.get("public_data")
        if profile_id is None or not isinstance(public_data, dict) or not public_data:
            continue
        profiles[str(profile_id)] = public_data
    return profiles

def discover_profile_photos():
    """Return public photo paths only for profiles eligible for discovery."""
    rows = get_client().rpc("discover_profile_photos").execute().data or []
    photos = {}
    for row in rows:
        profile_id = row.get("profile_id")
        photo_path = row.get("photo_path")
        if profile_id is None or not isinstance(photo_path, str) or not photo_path:
            continue
        photos.setdefault(str(profile_id), []).append(photo_path)
    return photos


def save_person(person, *, consents=None, consent_version=None):
    """Create a profile and record its independent optional-consent decisions."""
    profile_data = dict(person)
    photo_paths = profile_data.pop("Photos", []) or []
    profile_id = None
    attempted_consents = []
    allowed_consents = {
        "gender": "Gender",
        "interested_in": "Interested in",
        "religion": "Religion",
    }
    try:
        decisions = dict(consents or {})
        if set(decisions) - set(allowed_consents):
            raise ValueError("Unsupported profile consent category")
        if decisions and (
            not isinstance(consent_version, str) or not consent_version.strip()
        ):
            raise ValueError("A consent policy version is required")
        for consent_type, field_name in allowed_consents.items():
            granted = decisions.get(consent_type, False)
            if not isinstance(granted, bool):
                raise ValueError("Consent decisions must be boolean")
            value = profile_data.get(field_name)
            if granted and (
                value is None or not str(value).strip() or value == "Don't know"
            ):
                raise ValueError(
                    f"A valid {consent_type} value is required for consent"
                )
            if not granted:
                profile_data.pop(field_name, None)
    except Exception:
        _remove_uploaded_photos(photo_paths, "profile_consent_validation_rollback")
        raise

    try:
        if len(photo_paths) > MAX_PROFILE_PHOTOS:
            raise ValueError(
                f"A profile can have at most {MAX_PROFILE_PHOTOS} photos"
            )

        response = (
            get_client().table("people")
            .insert({"data": profile_data})
            .select("id")
            .execute()
        )
        rows = response.data or []
        if len(rows) != 1:
            raise RuntimeError("Could not confirm the newly created profile")
        profile_id = rows[0]["id"]

        if photo_paths:
            photo_rows = [
                {
                    "profile_id": profile_id,
                    "path": path,
                    "is_public": False,
                    "position": position,
                }
                for position, path in enumerate(photo_paths)
            ]
            get_client().table("profile_photos").insert(photo_rows).execute()

        for consent_type in sorted(allowed_consents):
            granted = decisions.get(consent_type, False)
            attempted_consents.append(consent_type)
            get_client().rpc(
                "record_profile_consent",
                {
                    "p_consent_type": consent_type,
                    "p_granted": granted,
                    "p_version": consent_version if granted else None,
                },
            ).execute()

    except Exception:
        # RPC calls are separate transactions. Try to revoke any partial grants
        # before removing the profile and its uploaded objects.
        if profile_id is not None:
            for consent_type in attempted_consents:
                try:
                    get_client().rpc(
                        "record_profile_consent",
                        {
                            "p_consent_type": consent_type,
                            "p_granted": False,
                            "p_version": None,
                        },
                    ).execute()
                except Exception:
                    logger.exception("Consent rollback failed for %s", consent_type)
        _remove_uploaded_photos(photo_paths, "profile_creation_rollback")
        if profile_id is not None:
            try:
                get_client().table("people").delete().eq(
                    "id", profile_id
                ).execute()
            except Exception:
                logger.exception("Profile rollback failed after registration error")
        raise

    return profile_id

def load_likes():
    rows = get_client().table("likes").select("from_id, to_id").execute().data
    likes = {}
    for r in rows:
        likes.setdefault(str(r["from_id"]), []).append(str(r["to_id"]))
    return likes

def like(me_id, other_id):
    get_client().table("likes").upsert(
        {"from_id": int(me_id), "to_id": int(other_id)},
        ignore_duplicates=True,
    ).execute()
    return str(me_id) in load_likes().get(str(other_id), [])

def get_matches(me_id):
    likes = load_likes()
    mine = likes.get(str(me_id), [])
    return [other for other in mine if str(me_id) in likes.get(other, [])]

def report_person(me_id, other_id, reason, details, name):
    get_client().table("reports").insert({
        "reporter_id": int(me_id), "reported_id": int(other_id),
        "reported_name": name, "reason": reason, "details": details[:1000],
    }).execute()

def block_person(me_id, other_id):
    get_client().table("blocks").upsert(
        {"blocker_id": int(me_id), "blocked_id": int(other_id)},
        ignore_duplicates=True,
    ).execute()

def unblock_person(me_id, other_id):
    get_client().table("blocks").delete().eq(
        "blocker_id", int(me_id)).eq("blocked_id", int(other_id)).execute()

def get_hidden_ids():
    rows = get_client().rpc("hidden_ids").execute().data or []
    return {str(next(iter(r.values())) if isinstance(r, dict) else r) for r in rows}

def get_my_blocks():
    rows = get_client().table("blocks").select("blocked_id").execute().data or []
    # Não consultamos people.data de terceiros para obter nomes privados.
    return {str(row["blocked_id"]): "" for row in rows}
