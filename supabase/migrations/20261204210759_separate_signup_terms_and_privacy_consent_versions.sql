-- Separate Terms of Use and Privacy Policy consent versions.
-- Existing consent_events rows are intentionally preserved as historical records.

create or replace function public.incluna_before_user_created(event jsonb)
returns jsonb
language plpgsql
set search_path = pg_catalog
as $function$
declare
    metadata jsonb;
begin
    metadata := coalesce(event -> 'user' -> 'user_metadata', '{}'::jsonb);

    if metadata ->> 'adult_declaration' is distinct from 'true'
       or metadata ->> 'terms_accepted' is distinct from 'true'
       or metadata ->> 'privacy_accepted' is distinct from 'true'
       or nullif(trim(metadata ->> 'terms_version'), '') is distinct from '2026-12-terms-draft-1'
       or nullif(trim(metadata ->> 'privacy_version'), '') is distinct from '2026-12-privacy-draft-1'
    then
        return jsonb_build_object(
            'error',
            jsonb_build_object(
                'http_code', 400,
                'message', 'Confirme sua maioridade e aceite as versões atuais dos Termos e da Política de Privacidade.'
            )
        );
    end if;

    return '{}'::jsonb;
end;
$function$;

create or replace function private.capture_signup_consent_events()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, private
as $function$
declare
    metadata jsonb;
    terms_version_value text;
    privacy_version_value text;
begin
    metadata := coalesce(NEW.raw_user_meta_data, '{}'::jsonb);
    terms_version_value := nullif(trim(metadata ->> 'terms_version'), '');
    privacy_version_value := nullif(trim(metadata ->> 'privacy_version'), '');

    if metadata ->> 'adult_declaration' = 'true'
       and metadata ->> 'terms_accepted' = 'true'
       and metadata ->> 'privacy_accepted' = 'true'
    then
        if terms_version_value is distinct from '2026-12-terms-draft-1'
           or privacy_version_value is distinct from '2026-12-privacy-draft-1'
        then
            raise exception 'Unsupported terms or privacy consent version';
        end if;

        insert into private.consent_events (
            user_id, consent_type, granted, policy_version, source
        )
        values
            (NEW.id, 'adult_declaration', true, terms_version_value, 'signup'),
            (NEW.id, 'terms', true, terms_version_value, 'signup'),
            (NEW.id, 'privacy', true, privacy_version_value, 'signup');
    elsif metadata ?| array[
        'adult_declaration', 'terms_accepted', 'privacy_accepted',
        'terms_version', 'privacy_version'
    ] then
        raise exception 'Complete signup consent is required';
    end if;

    return NEW;
end;
$function$;

create or replace function private.enforce_invite_code()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, private, extensions
as $function$
declare
    submitted_code text;
    stored_hash text;
    metadata jsonb;
begin
    metadata := coalesce(NEW.raw_user_meta_data, '{}'::jsonb);

    if metadata ->> 'adult_declaration' is distinct from 'true'
       or metadata ->> 'terms_accepted' is distinct from 'true'
       or metadata ->> 'privacy_accepted' is distinct from 'true'
    then
        raise exception 'Required signup consent is missing'
            using errcode = '42501';
    end if;

    if nullif(trim(metadata ->> 'terms_version'), '') is distinct from '2026-12-terms-draft-1'
       or nullif(trim(metadata ->> 'privacy_version'), '') is distinct from '2026-12-privacy-draft-1'
    then
        raise exception 'Unsupported terms or privacy consent version'
            using errcode = '42501';
    end if;

    submitted_code := metadata ->> 'invite_code';

    if submitted_code is null or btrim(submitted_code) = '' then
        raise exception 'Valid invitation code required'
            using errcode = '42501';
    end if;

    select invite_code_hash
      into stored_hash
      from private.invite_config
     where singleton = true;

    if stored_hash is null
       or encode(extensions.digest(submitted_code, 'sha256'), 'hex') <> stored_hash
    then
        raise exception 'Valid invitation code required'
            using errcode = '42501';
    end if;

    NEW.raw_user_meta_data :=
        coalesce(NEW.raw_user_meta_data, '{}'::jsonb) - 'invite_code';

    return NEW;
end;
$function$;
