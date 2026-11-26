import pandas as pd
import streamlit as st
import db

from db import load_registered, save_person, like, get_matches
from main import ranked_search, generate_people
from tipos import FIELDS, REQUIRED_FIELDS, UNKNOWN

def new_people():
    st.session_state.people = generate_people(200)

if "people" not in st.session_state:
    new_people()

st.warning("Versão de demonstração: não digite dados pessoais reais.")

st.header("Cadastro")
with st.form("register"):
    name = st.text_input("Name")
    age = st.number_input("Age", 18, 100, 25)
    profile = {"Name": name, "Age": age}
    for field, options in FIELDS.items():
        if field == "Age":
            continue
        if field in REQUIRED_FIELDS:
            profile[field] = st.selectbox(field, options)
        else:
            profile[field] = st.selectbox(
                field, [UNKNOWN, *options],
                help="Not sure? Keep 'Don't know'.",
            )
    submitted = st.form_submit_button("Register")

if submitted and name:
    save_person(profile)
    st.success("Cadastrado!")

age_range = st.sidebar.slider("Idade", 18, 100, (18, 40))

filters = {}
required, wanted = {}, {}
for field, options in FIELDS.items():
    if field == "Age":
        continue
    selected = st.sidebar.multiselect(field, options)
    if selected:
        must = st.sidebar.checkbox("Obrigatório", key=f"must_{field}")
        (required if must else wanted)[field] = selected

min_match = st.sidebar.slider("Compatibilidade mínima (%)", 0, 100, 0) / 100
source = st.sidebar.radio("Dados", ["Fake", "Cadastrados"])
people = st.session_state.people if source == "Fake" else load_registered()
me_id = st.sidebar.selectbox(
    "Buscar como",
    [None] + list(people.keys()),
    format_func=lambda i: "Ninguém" if i is None
    else people[i].get("Name", f"Pessoa {i}"),
)
st.write("Total people:", len(people))
results = ranked_search(people, required, wanted, age_range, min_match, me_id)
st.write("Results:", len(results))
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

if me_id is not None:
    st.subheader("Meus matches")
    for other in get_matches(me_id):
        st.write(people.get(other, {}).get("Name", other))
st.button("Generate People", on_click=new_people)
st.write(f"{len(results)} pessoas encontradas")
st.data_editor(pd.DataFrame.from_dict(results, orient="index"))