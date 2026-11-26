import streamlit as st
from supabase import create_client

@st.cache_resource
def get_client():
    return create_client(st.secrets["SUPABASE_URL"], st.secrets["SUPABASE_KEY"])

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
        {"from_id": int(me_id), "to_id": int(other_id)}
    ).execute()
    # True = a outra pessoa já tinha curtido de volta
    return str(me_id) in load_likes().get(str(other_id), [])

def get_matches(me_id):
    likes = load_likes()
    mine = likes.get(str(me_id), [])
    return [other for other in mine if str(me_id) in likes.get(other, [])]