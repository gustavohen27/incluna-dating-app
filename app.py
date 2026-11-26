import pandas as pd
import streamlit as st

from db import (load_registered, save_person, like, get_matches,
                sign_in, sign_up, sign_out, get_my_profile, delete_my_profile, get_relations)
from main import ranked_search, generate_people, default_filters
from tipos import FIELDS, REQUIRED_FIELDS, UNKNOWN, CATEGORIES

st.set_page_config(page_title="Ino Dating", layout="wide")
# ---------- Login ----------
if "user" not in st.session_state:
    st.title("Ino Dating")
    tab_login, tab_signup = st.tabs(["Log in", "Sign up"])

    with tab_login:
        email = st.text_input("Email", key="login_email")
        password = st.text_input("Password", type="password", key="login_password")
        if st.button("Log in"):
            try:
                sign_in(email, password)
                st.rerun()
            except Exception:
                st.error("Login failed. Check your email and password.")

    with tab_signup:
        email = st.text_input("Email", key="signup_email")
        password = st.text_input("Password (6+ characters)", type="password",
                                 key="signup_password")
        if st.button("Create account"):
            try:
                sign_up(email, password)
                st.success("Account created. Now log in.")
            except Exception:
                st.error("Could not create the account.")
    st.stop()

st.sidebar.write(f"Logged in as {st.session_state.user.email}")
st.sidebar.button("Log out", on_click=sign_out)

st.warning("Versão de demonstração: não digite dados pessoais reais.")

# ---------- Onboarding / My profile ----------
my_id, my_profile = get_my_profile()

if my_profile is None:
    st.title("Welcome to Ino Dating")
    st.subheader("Create your profile to get started")
    with st.form("register"):
        name = st.text_input("Name")
        age = st.number_input("Age (18+)", 18, 100, 25)
        profile = {"Name": name, "Age": age}
        for category, fields in CATEGORIES.items():
            with st.expander(category, expanded=(category == "Basics")):
                for field in fields:
                    if field in REQUIRED_FIELDS:
                        profile[field] = st.selectbox(field, FIELDS[field], key=f"reg_{field}")
                    else:
                        profile[field] = st.selectbox(
                            field, [UNKNOWN, *FIELDS[field]], key=f"reg_{field}",
                            help="Not sure? Keep 'Don't know'.",
                        )
        submitted = st.form_submit_button("Create profile")

    if submitted:
        if not name.strip():
            st.error("Please enter your name.")
        else:
            try:
                save_person(profile)
            except Exception as e:
                st.error(f"Could not save profile: {e}")
            else:
                st.rerun()
    st.stop()

with st.sidebar.expander("My profile"):
    st.write(my_profile.get("Name", ""))
    if st.button("Delete my profile"):
        delete_my_profile()
        st.rerun()

# ---------- Fake data ----------
def new_people():
    st.session_state.people = generate_people(200)

if "people" not in st.session_state:
    new_people()

# ---------- Search filters ----------
age_range = st.sidebar.slider("Idade", 18, 100, (18, 40))

only_interested_in_me = st.sidebar.checkbox("Only people interested in me", value=True)

defaults = default_filters(my_profile)
required, wanted = {}, {}
for category, fields in CATEGORIES.items():
    with st.sidebar.expander(category, expanded=(category == "Basics")):
        for field in fields:
            selected = st.multiselect(
                field, FIELDS[field],
                default=defaults.get(field, []), key=f"filter_{field}",
            )
            if selected:
                must = st.checkbox("Obrigatório", value=field in defaults,
                                   key=f"must_{field}")
                (required if must else wanted)[field] = selected

min_match = st.sidebar.slider("Compatibilidade mínima (%)", 0, 100, 0) / 100
source = st.sidebar.radio("Dados", ["Fake", "Cadastrados"])
if source == "Fake":
    st.sidebar.button("Generate People", on_click=new_people)

people = st.session_state.people if source == "Fake" else load_registered()
me_id = my_id if source == "Cadastrados" else None

# ---------- Results ----------
results = ranked_search(people, required, wanted, age_range, min_match,
                        me_id, only_interested_in_me)
st.write(f"{len(results)} pessoas encontradas")
st.data_editor(pd.DataFrame.from_dict(results, orient="index"))

if me_id is not None and results:
    target = st.selectbox(
        "Curtir quem?", list(results.keys()),
        format_func=lambda i: results[i].get("Name", f"Pessoa {i}"),
    )
    if st.button("Curtir"):
        if like(me_id, target):
            st.success("Deu match!")
        else:
            st.info("Curtida enviada.")

@st.fragment(run_every="10s")
def show_matches(me_id):
    matches, pending = get_relations(me_id)
    names = load_registered()

    st.subheader("Liked you")
    if not pending:
        st.caption("No one yet.")
    for other in pending:
        person = names.get(other, {})
        col_name, col_btn = st.columns([3, 1])
        col_name.write(f"{person.get('Name', other)}, {person.get('Age', '')}")
        if col_btn.button("Like back", key=f"back_{other}"):
            like(me_id, other)
            st.rerun()

    st.subheader("My matches")
    if not matches:
        st.caption("No matches yet.")
    for other in matches:
        st.write(names.get(other, {}).get("Name", other))

if me_id is not None:
    show_matches(me_id)