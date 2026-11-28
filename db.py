import streamlit as st
import io
import uuid
from PIL import Image, ImageOps
from supabase import create_client

BUCKET = "photos"

def upload_photo(uploaded_file):
    user_id = st.session_state.user.id
    image = ImageOps.exif_transpose(Image.open(uploaded_file)).convert("RGB")
    image.thumbnail((1080, 1080))
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=85)  # sem EXIF: remove o GPS
    path = f"{user_id}/{uuid.uuid4().hex}.jpg"
    get_client().storage.from_(BUCKET).upload(
        path, buffer.getvalue(), {"content-type": "image/jpeg"}
    )
    return path

def photo_urls(paths):
    if not paths:
        return []
    items = get_client().storage.from_(BUCKET).create_signed_urls(list(paths), 3600)
    base = st.secrets["SUPABASE_URL"] + "/storage/v1"
    urls = []
    for item in items:
        url = item.get("signedURL") or item.get("signedUrl")
        if url:
            urls.append(base + url if url.startswith("/") else url)
    return urls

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
    """Update visibility for the signed-in user's own profile only."""
    from profile_schema import FIELD_IDS, validate_visibility

    allowed_ids = set(FIELD_IDS.values())
    current = get_my_visibility()
    updated = dict(current)

    for field_id, value in settings.items():
        if field_id not in allowed_ids and not str(field_id).startswith("custom."):
            raise ValueError(f"Unknown profile field ID: {field_id}")
        updated[field_id] = validate_visibility(value)

    get_client().table("people").update(
        {"visibility": updated}
    ).eq("user_id", st.session_state.user.id).execute()
    return updated

def get_relations(me_id):
    likes = load_likes()
    mine = set(likes.get(str(me_id), []))
    received = {uid for uid, targets in likes.items() if str(me_id) in targets}
    # matches = curtidas nos dois sentidos; pending = curtiram você, você ainda não
    return mine & received, received - mine

def delete_my_profile():
    _, profile = get_my_profile()
    paths = (profile or {}).get("Photos", [])
    if paths:
        get_client().storage.from_(BUCKET).remove(paths)
    get_client().table("people").delete().eq(
        "user_id", st.session_state.user.id
    ).execute()

def get_client():
    if "client" not in st.session_state:
        st.session_state.client = create_client(
            st.secrets["SUPABASE_URL"], st.secrets["SUPABASE_KEY"]
        )
    return st.session_state.client

def sign_up(email, password):
    get_client().auth.sign_up({"email": email, "password": password})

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

def save_person(person):
    get_client().table("people").insert({"data": person}).execute()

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
