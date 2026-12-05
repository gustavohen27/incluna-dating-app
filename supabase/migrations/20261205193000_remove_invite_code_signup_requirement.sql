-- Remove the invitation-code requirement while retaining server-side
-- age declaration and legal-consent/version validation.
-- The trigger remains enabled and strips any legacy invite_code metadata.

create or replace function private.enforce_invite_code()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, private, extensions
as $function$
declare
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

    if nullif(trim(metadata ->> 'terms_version'), '') is distinct from '2026-12-terms-2'
       or nullif(trim(metadata ->> 'privacy_version'), '') is distinct from '2026-12-privacy-2'
    then
        raise exception 'Unsupported terms or privacy consent version'
            using errcode = '42501';
    end if;

    NEW.raw_user_meta_data := coalesce(NEW.raw_user_meta_data, '{}'::jsonb) - 'invite_code';
    return NEW;
end;
$function$;
