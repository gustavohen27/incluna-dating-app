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

    if nullif(trim(metadata ->> 'terms_version'), '') is distinct from '2026-12-draft-2' then
        raise exception 'Unsupported terms and privacy consent version'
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
