-- Incluna consent ledger and signup validation.
-- Applied to production project jgxkfuwucshbvfbexrtl.
-- Auth Hook: Before User Created -> public.incluna_before_user_created

create table private.consent_events (
    id bigint generated always as identity primary key,
    user_id uuid not null references auth.users(id) on delete cascade,
    consent_type text not null check (
        consent_type in (
            'adult_declaration', 'terms', 'privacy',
            'gender', 'interested_in', 'religion'
        )
    ),
    granted boolean not null,
    policy_version text,
    source text not null check (
        source in ('signup', 'profile_management')
    ),
    created_at timestamptz not null default now()
);

create index consent_events_user_created_idx
    on private.consent_events (user_id, created_at desc);

alter table private.consent_events enable row level security;
revoke all on table private.consent_events from public, anon, authenticated;

create or replace function public.incluna_before_user_created(event jsonb)
returns jsonb
language plpgsql
set search_path = pg_catalog
as $$
declare
    metadata jsonb;
begin
    metadata := coalesce(event -> 'user' -> 'user_metadata', '{}'::jsonb);

    if metadata ->> 'adult_declaration' is distinct from 'true'
       or metadata ->> 'terms_accepted' is distinct from 'true'
       or metadata ->> 'privacy_accepted' is distinct from 'true'
       or nullif(trim(metadata ->> 'terms_version'), '') is null
    then
        return jsonb_build_object(
            'error',
            jsonb_build_object(
                'http_code', 400,
                'message', 'Confirme sua maioridade e aceite os Termos e a Política de Privacidade.'
            )
        );
    end if;

    return '{}'::jsonb;
end;
$$;

grant execute on function public.incluna_before_user_created(jsonb) to supabase_auth_admin;
revoke execute on function public.incluna_before_user_created(jsonb)
    from public, anon, authenticated;

create or replace function private.capture_signup_consent_events()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
declare
    metadata jsonb;
    version_value text;
begin
    metadata := coalesce(NEW.raw_user_meta_data, '{}'::jsonb);
    version_value := nullif(trim(metadata ->> 'terms_version'), '');

    if metadata ->> 'adult_declaration' = 'true'
       and metadata ->> 'terms_accepted' = 'true'
       and metadata ->> 'privacy_accepted' = 'true'
       and version_value is not null
    then
        insert into private.consent_events (
            user_id, consent_type, granted, policy_version, source
        )
        values
            (NEW.id, 'adult_declaration', true, version_value, 'signup'),
            (NEW.id, 'terms', true, version_value, 'signup'),
            (NEW.id, 'privacy', true, version_value, 'signup');
    end if;

    return NEW;
end;
$$;

revoke all on function private.capture_signup_consent_events()
    from public, anon, authenticated;

drop trigger if exists capture_signup_consent_events on auth.users;
create trigger capture_signup_consent_events
after insert on auth.users
for each row execute function private.capture_signup_consent_events();

create or replace function public.record_profile_consent(
    p_consent_type text,
    p_granted boolean,
    p_version text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
    current_user_id uuid;
    field_name text;
    field_id text;
    profile_data jsonb;
begin
    current_user_id := auth.uid();

    if current_user_id is null or not public.account_can_write() then
        raise exception 'Active authenticated account required';
    end if;

    if p_consent_type = 'gender' then
        field_name := 'Gender';
        field_id := 'basics.gender';
    elsif p_consent_type = 'interested_in' then
        field_name := 'Interested in';
        field_id := 'basics.interested_in';
    elsif p_consent_type = 'religion' then
        field_name := 'Religion';
        field_id := 'lifestyle.religion';
    else
        raise exception 'Unsupported consent type';
    end if;

    if p_granted is null then
        raise exception 'Consent decision is required';
    end if;

    select data into profile_data
      from public.people
     where user_id = current_user_id
     for update;

    if not found then
        raise exception 'Profile not found';
    end if;

    if p_granted then
        if nullif(trim(coalesce(profile_data ->> field_name, '')), '') is null
           or profile_data ->> field_name = 'Don''t know'
        then
            raise exception 'A value is required for this consent';
        end if;

        if nullif(trim(coalesce(p_version, '')), '') is null then
            raise exception 'Consent version is required';
        end if;
    else
        update public.people
           set data = coalesce(data, '{}'::jsonb) - field_name,
               visibility = coalesce(visibility, '{}'::jsonb) - field_id
         where user_id = current_user_id;
    end if;

    insert into private.consent_events (
        user_id, consent_type, granted, policy_version, source
    )
    values (
        current_user_id, p_consent_type, p_granted,
        nullif(trim(coalesce(p_version, '')), ''),
        'profile_management'
    );
end;
$$;

revoke all on function public.record_profile_consent(text, boolean, text)
    from public, anon, authenticated;
grant execute on function public.record_profile_consent(text, boolean, text)
    to authenticated;
