import pandas as pd
import streamlit as st
from db import (discover_profiles, discover_profile_photos, save_person,
                like, get_matches, sign_in, sign_up, sign_out, get_my_profile,
                delete_my_account, get_relations, upload_photos, get_my_photo_images, get_public_photo_images,
                get_my_photos, set_my_photo_visibility,
                get_my_photo_consent, set_my_photo_consent,
                report_person, block_person, unblock_person, get_hidden_ids,
                get_my_blocks, get_my_visibility, save_my_visibility,
                validate_session, MAX_PROFILE_PHOTOS, ProfilePhotoLimitError)
from legal import (TERMS_TEXT, PRIVACY_TEXT, TERMS_VERSION, PRIVACY_VERSION, CONSENT_ADULT,
                   CONSENT_TERMS, CONSENT_PHOTOS, CONSENT_PHOTO_OWNERSHIP, PHOTO_CONSENT_VERSION,
                   unfilled_placeholders)
from main import ranked_search, generate_people, default_filters, public_row
from tipos import FIELDS, REQUIRED_FIELDS, UNKNOWN, CATEGORIES, REPORT_REASONS
from profile_schema import get_field_registry

st.set_page_config(page_title="Incluna", layout="wide")

# Revalidate an existing login before accessing profile data.
if "user" in st.session_state:
    try:
        validate_session()
    except Exception:
        st.error(
            "Não foi possível verificar sua sessão com segurança. "
            "Verifique sua conexão e tente novamente."
        )
        st.stop()

# ---------- Login ----------
if "user" not in st.session_state:
    st.title("Incluna")
    if st.session_state.pop("account_deleted_notice", False):
        st.success("Your account deletion has been completed.")
    with st.expander("Termos de Uso e Política de Privacidade"):
        st.markdown(TERMS_TEXT)
        st.markdown(PRIVACY_TEXT)
    tab_login, tab_signup = st.tabs(["Log in", "Sign up"])

    with tab_login:
        email = st.text_input("Email", key="login_email")
        password = st.text_input("Password", type="password", key="login_password")
        if st.button("Log in"):
            try:
                sign_in(email, password)
                st.rerun()
            except Exception:
                st.error("Não foi possível entrar. Confira seu e-mail e senha e tente novamente.")

    with tab_signup:
        email = st.text_input("Email", key="signup_email")
        password = st.text_input("Password (12+ characters)", type="password",
                                 key="signup_password")
        invite = st.text_input("Invite code", key="signup_invite")
        is_adult = st.checkbox(CONSENT_ADULT, key="signup_adult")
        accepts_terms = st.checkbox(
            "Li e aceito os Termos de Uso.", key="signup_terms"
        )
        accepts_privacy = st.checkbox(
            "Li e aceito a Política de Privacidade.", key="signup_privacy"
        )
        st.caption(
            "Informações como gênero, interesse e religião serão opcionais. "
            "Você poderá usar o Incluna sem informar esses dados."
        )
        invite_code = st.secrets.get("INVITE_CODE", "")
        if st.button("Create account"):
            if not invite_code:
                st.error("Sign-ups are closed.")
            elif invite != invite_code:
                st.error("Invalid invite code.")
            elif not (is_adult and accepts_terms and accepts_privacy):
                st.error("Para continuar, confirme sua maioridade e aceite os Termos e a Política de Privacidade.")
            elif len(password) < 12:
                st.error("A senha precisa ter pelo menos 12 caracteres.")
            else:
                try:
                    response = sign_up(
                        email, password, invite,
                        adult_declaration=is_adult,
                        terms_accepted=accepts_terms,
                        privacy_accepted=accepts_privacy,
                        terms_version=TERMS_VERSION,
                        privacy_version=PRIVACY_VERSION,
                    )
                    if getattr(response, "session", None):
                        st.success("Conta criada. Você já pode entrar.")
                    else:
                        st.success(
                            "Solicitação de cadastro enviada. Confira sua caixa de "
                            "entrada e a pasta de spam para confirmar seu e-mail, "
                            "se a confirmação estiver habilitada."
                        )
                except Exception:
                    st.error("Não foi possível criar a conta. Confira os dados e tente novamente mais tarde.")
    st.stop()

# ---------- Onboarding ----------
my_id, my_profile = get_my_profile()

if my_profile is None:
    st.title("Welcome to Incluna")
    st.button("Log out", on_click=sign_out)
    st.subheader("Create your profile to get started")

    with st.expander("Termos de Uso"):
        st.markdown(TERMS_TEXT)
    with st.expander("Política de Privacidade"):
        st.markdown(PRIVACY_TEXT)

    with st.form("register"):
        name = st.text_input("Name")
        age = st.number_input("Age (18+)", 18, 100, 25)
        profile = {"Name": name, "Age": age}
        consent_choices = {}
        for category, fields in CATEGORIES.items():
            with st.expander(category, expanded=(category == "Basics")):
                for field in fields:
                    if field in REQUIRED_FIELDS:
                        profile[field] = st.selectbox(
                            field, FIELDS[field], key=f"reg_{field}")
                    else:
                        profile[field] = st.selectbox(
                            field, [UNKNOWN, *FIELDS[field]], key=f"reg_{field}",
                            help="Not sure? Keep 'Don't know'.",
                        )
                    if field in {"Gender", "Interested in", "Religion"}:
                        consent_key = {
                            "Gender": "gender",
                            "Interested in": "interested_in",
                            "Religion": "religion",
                        }[field]
                        consent_choices[consent_key] = st.checkbox(
                            f"Consinto em utilizar {field.lower()} para personalizar "
                            "minha experiência e, quando público, aparecer na descoberta.",
                            key=f"consent_{consent_key}",
                            help="Opcional. Você pode usar o Incluna sem fornecer "
                                 "ou compartilhar esta informação.",
                        )
        files = st.file_uploader(
            f"Photos (up to {MAX_PROFILE_PHOTOS})", type=["jpg", "jpeg", "png", "webp"],
            accept_multiple_files=True,
        )
        accepts_photo_ownership = st.checkbox(
            CONSENT_PHOTO_OWNERSHIP + " (obrigatório só se você enviar fotos)")
        accepts_photos = st.checkbox(
            CONSENT_PHOTOS + " (obrigatório só se você enviar fotos)")
        is_adult = st.checkbox(CONSENT_ADULT)
        accepts_terms = st.checkbox(CONSENT_TERMS)
        submitted = st.form_submit_button("Create profile")

    if submitted:
        if not name.strip():
            st.error("Digite seu nome.")
        elif not (is_adult and accepts_terms):
            st.error("Marque as caixas de maioridade e aceite dos Termos e da Política de Privacidade.")
        elif any(
            consent_choices.get(consent_type)
            and profile.get(field) in (None, UNKNOWN)
            for consent_type, field in (
                ("gender", "Gender"),
                ("interested_in", "Interested in"),
                ("religion", "Religion"),
            )
        ):
            st.error("Escolha uma resposta válida para cada dado cujo uso você autorizou.")
        elif files and not (accepts_photos and accepts_photo_ownership):
            st.error("Confirme a titularidade das fotos e autorize seu armazenamento e processamento para enviá-las.")
        elif len(files) > MAX_PROFILE_PHOTOS:
            st.error(f"Envie no máximo {MAX_PROFILE_PHOTOS} fotos.")
        else:
            try:
                for consent_type, field in (
                    ("gender", "Gender"),
                    ("interested_in", "Interested in"),
                    ("religion", "Religion"),
                ):
                    if not consent_choices.get(consent_type):
                        profile.pop(field, None)
                photo_consent_granted = False
                try:
                    if files:
                        set_my_photo_consent(True, PHOTO_CONSENT_VERSION)
                        photo_consent_granted = True
                        profile["Photos"] = upload_photos(files)
                    save_person(
                        profile,
                        consents=consent_choices,
                        consent_version=TERMS_VERSION,
                    )
                except Exception:
                    if photo_consent_granted:
                        try:
                            set_my_photo_consent(False)
                        except Exception:
                            st.error(
                                "Não foi possível confirmar a revogação do consentimento "
                                "de fotos. Não envie novas fotos até verificar as configurações."
                            )
                    raise
            except ProfilePhotoLimitError:
                st.error("Você já atingiu o limite de 6 fotos. Remova uma foto antes de tentar novamente.")
            except Exception:
                st.error("Não foi possível salvar o perfil. Verifique sua conexão e tente novamente.")
            else:
                st.rerun()
    st.stop()

st.sidebar.write(f"Logged in as {st.session_state.user.email}")
st.sidebar.button("Log out", on_click=sign_out)

with st.sidebar.expander("Termos e Privacidade"):
    st.markdown("**Termos de Uso**")
    st.markdown(TERMS_TEXT)
    st.markdown("**Política de Privacidade**")
    st.markdown(PRIVACY_TEXT)

if st.secrets.get("DEV_MODE", False) and unfilled_placeholders():
    st.sidebar.warning("Campos jurídicos a preencher: "
                       + ", ".join(unfilled_placeholders()))

st.warning("Demo version: upload only photos of yourself, or avatars.")

# ---------- Profile privacy settings ----------
with st.sidebar.expander("Privacy settings"):
    st.caption(
        "All fields start private. Only fields you mark as Public can appear "
        "in discovery, filters, or compatibility."
    )
    current_visibility = get_my_visibility()
    field_registry = get_field_registry()
    fields_by_category = {"Basics": [], **{name: [] for name in CATEGORIES if name != "Basics"}}
    for definition in field_registry.values():
        fields_by_category.setdefault(definition.category, []).append(definition)

    with st.form("privacy_settings"):
        new_visibility = {}
        for category, definitions in fields_by_category.items():
            if not definitions:
                continue
            st.markdown(f"**{category}**")
            for definition in sorted(definitions, key=lambda item: item.label):
                is_public = st.checkbox(
                    f"{definition.label} — Public",
                    value=current_visibility.get(definition.field_id, "private") == "public",
                    key=f"privacy_{definition.field_id}",
                    help="When unchecked, this information is private.",
                )
                new_visibility[definition.field_id] = (
                    "public" if is_public else "private"
                )
        save_privacy = st.form_submit_button("Save privacy settings")

    if save_privacy:
        try:
            save_my_visibility(new_visibility)
        except Exception:
            st.error("Não foi possível salvar as configurações de privacidade. Tente novamente.")
        else:
            st.success("Privacy settings saved.")
            st.rerun()

with st.sidebar.expander("My profile"):
    st.write(my_profile.get("Name", ""))

    current_photo_consent = get_my_photo_consent()
    with st.form("photo_consent_settings"):
        new_photo_consent = st.checkbox(
            "Autorizo o Incluna a armazenar e processar minhas fotos.",
            value=current_photo_consent,
            help=(
                "Esta autorização é separada da publicação. Cada foto continua "
                "privada até você permitir sua visualização por outras pessoas."
            ),
        )
        save_photo_consent = st.form_submit_button("Save photo consent")
    if save_photo_consent and new_photo_consent != current_photo_consent:
        try:
            set_my_photo_consent(
                new_photo_consent,
                PHOTO_CONSENT_VERSION if new_photo_consent else None,
            )
        except Exception:
            st.error("Não foi possível atualizar o consentimento de fotos.")
        else:
            st.success(
                "Consentimento revogado. Todas as fotos foram tornadas privadas."
                if not new_photo_consent
                else "Consentimento registrado. Suas fotos continuam privadas até você publicá-las."
            )
            st.rerun()

    my_photos = get_my_photos(my_id)
    if my_photos and current_photo_consent:
        st.caption(
            "Photos are private by default. Allow other signed-in users to "
            "see each photo individually."
        )
        with st.form("photo_privacy_settings"):
            photo_visibility = {}
            for photo in my_photos:
                images = get_my_photo_images([photo["path"]])
                if images:
                    st.image(images[0], width=100)
                photo_visibility[photo["id"]] = st.checkbox(
                    "Allow other users to see this photo",
                    value=bool(photo["is_public"]),
                    key=f"photo_public_{photo['id']}",
                )
            save_photo_privacy = st.form_submit_button("Save photo privacy")

        if save_photo_privacy:
            try:
                for photo in my_photos:
                    desired = photo_visibility[photo["id"]]
                    if desired != bool(photo["is_public"]):
                        set_my_photo_visibility(
                            my_id, photo["id"], desired
                        )
            except Exception:
                st.error("Não foi possível salvar a privacidade das fotos. Tente novamente.")
            else:
                st.success("Photo privacy settings saved.")
                st.rerun()
    elif my_photos:
        st.caption("As fotos permanecem privadas porque o consentimento foi revogado.")
    else:
        st.caption("No profile photos uploaded.")

    st.warning(
        "Account deletion is permanent. It removes your sign-in identity, "
        "profile, likes, blocks, and profile photos. Reports are retained "
        "according to the safety-retention policy, with deleted profiles unlinked."
    )
    with st.form("delete_account_confirmation"):
        st.caption("To confirm, type DELETE below.")
        deletion_confirmation = st.text_input(
            "Type DELETE to permanently delete your account",
            key="delete_account_confirmation_text",
        )
        submit_deletion = st.form_submit_button("Permanently delete my account")

    if submit_deletion:
        if deletion_confirmation.strip().lower() != "delete":
            st.error("The confirmation text does not match. Your account was not deleted.")
        else:
            try:
                delete_my_account(deletion_confirmation)
            except Exception:
                st.error(
                    "The request failed or its completion could not be confirmed. "
                    "We will not assume the account was deleted. Check the account "
                    "state in Supabase before attempting another deletion."
                )
            else:
                st.session_state.account_deleted_notice = True
                st.rerun()

with st.sidebar.expander("Blocked people"):
    blocked = get_my_blocks()
    if not blocked:
        st.caption("No one blocked.")
    for other, name in blocked.items():
        if st.button(f"Unblock {name or other}", key=f"unblock_{other}"):
            unblock_person(my_id, other)
            st.rerun()

# ---------- Fake data ----------
def new_people():
    st.session_state.people = generate_people(200)

if "people" not in st.session_state:
    new_people()

# ---------- Search filters ----------
age_range = st.sidebar.slider("Idade", 18, 100, (18, 40))
min_match = st.sidebar.slider("Compatibilidade mínima (%)", 0, 100, 0) / 100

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


source = st.sidebar.radio("Dados", ["Fake", "Cadastrados"])
if source == "Fake":
    st.sidebar.button("Generate People", on_click=new_people)

me_id = my_id if source == "Cadastrados" else None
people = st.session_state.people if source == "Fake" else discover_profiles()
if me_id is not None:
    hidden = get_hidden_ids()
    people = {k: v for k, v in people.items() if k not in hidden}

if "notice" in st.session_state:
    st.success(st.session_state.pop("notice"))

# ---------- Results ----------
results = ranked_search(
    people, required, wanted, age_range, min_match,
    me_id, only_interested_in_me,
    viewer_profile=my_profile if me_id is not None else None,
)
st.write(f"{len(results)} pessoas encontradas")
rows = {id_: public_row(person) for id_, person in results.items()}
df = pd.DataFrame.from_dict(rows, orient="index")
pct_columns = [c for c in df.columns if str(c).endswith("%")]
st.dataframe(
    df,
    column_config={
        c: st.column_config.ProgressColumn(c, min_value=0, max_value=100, format="%d%%")
        for c in pct_columns
    },
)
if me_id is not None and results:
    # Load only paths returned by the discovery RPC, then recheck the current
    # viewer's authorization before downloading each image.
    public_photo_paths = discover_profile_photos()
    target = st.selectbox(
        "Curtir quem?", list(results.keys()),
        format_func=lambda i: results[i].get("Name", f"Pessoa {i}"),
    )

    selected_photo_paths = public_photo_paths.get(str(target), [])
    selected_photo_images = get_public_photo_images(selected_photo_paths)
    if selected_photo_images:
        st.image(selected_photo_images, width=220)
    else:
        st.caption("This profile has no public photos.")

    if st.button("Curtir"):
        if like(me_id, target):
            st.success("Deu match!")
        else:
            st.info("Curtida enviada.")

    with st.expander("Report or block this person"):
        reason = st.selectbox("Reason", REPORT_REASONS)
        details = st.text_area("Details (optional)", max_chars=500)
        col_report, col_block = st.columns(2)
        if col_report.button("Report and block"):
            report_person(me_id, target, reason, details,
                          results[target].get("Name", ""))
            block_person(me_id, target)
            st.session_state.notice = "Thank you. We will review your report."
            st.rerun()
        if col_block.button("Block only"):
            block_person(me_id, target)
            st.session_state.notice = "Person blocked."
            st.rerun()

@st.fragment(run_every="10s")
def show_matches(me_id):
    matches, pending = get_relations(me_id)
    hidden = get_hidden_ids()
    matches, pending = matches - hidden, pending - hidden
    # Match status does not grant access to private profile fields.
    # This RPC returns only fields each person has made public.
    public_profiles = discover_profiles()

    st.subheader("Liked you")
    if not pending:
        st.caption("No one yet.")
    for other in pending:
        person = public_profiles.get(str(other), {})
        display_name = person.get("Name") or "Perfil"
        age = person.get("Age")
        age_text = f", {age}" if age is not None else ""
        col_name, col_btn = st.columns([3, 1])
        col_name.write(f"{display_name}{age_text}")
        if col_btn.button("Like back", key=f"back_{other}"):
            like(me_id, other)
            st.rerun()

    st.subheader("My matches")
    if not matches:
        st.caption("No matches yet.")
    for other in matches:
        person = public_profiles.get(str(other), {})
        st.write(person.get("Name") or "Perfil")

if me_id is not None:
    show_matches(me_id)