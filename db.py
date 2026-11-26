import streamlit as st
from supabase import create_client

def get_my_profile():
    rows = (
        get_client().table("people").select("id, data")
        .eq("user_id", st.session_state.user.id).execute().data
    )
    if rows:
        return str(rows[0]["id"]), rows[0]["data"]
    return None, None

def get_relations(me_id):
    likes = load_likes()
    mine = set(likes.get(str(me_id), []))
    received = {uid for uid, targets in likes.items() if str(me_id) in targets}
    # matches = curtidas nos dois sentidos; pending = curtiram você, você ainda não
    return mine & received, received - mine

def delete_my_profile():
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
    rows = get_client().table("people").select("id, data").execute().data
    return {str(r["id"]): r["data"] for r in rows}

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