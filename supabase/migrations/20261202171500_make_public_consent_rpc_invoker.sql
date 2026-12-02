create or replace function public.record_profile_consent(
    p_consent_type text,
    p_granted boolean,
    p_version text default null
)
returns void
language plpgsql
security invoker
set search_path = pg_catalog, private
as $function$
begin
    perform private.record_profile_consent(
        p_consent_type, p_granted, p_version
    );
end;
$function$;

revoke all on function public.record_profile_consent(text, boolean, text)
    from public, anon;
grant execute on function public.record_profile_consent(text, boolean, text)
    to authenticated;

revoke all on function private.record_profile_consent(text, boolean, text)
    from public, anon;
grant execute on function private.record_profile_consent(text, boolean, text)
    to authenticated;
