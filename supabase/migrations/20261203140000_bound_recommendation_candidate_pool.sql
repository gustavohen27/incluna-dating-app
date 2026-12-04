create or replace function private.list_recommendation_candidates_impl(p_limit integer default 100)
returns table(profile_id bigint, public_data jsonb)
language plpgsql stable security definer set search_path to ''
as $function$
declare v_viewer_id bigint;
begin
  if auth.uid() is null or not private.account_can_write_impl() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'invalid_candidate_limit' using errcode = '22023';
  end if;
  select id into v_viewer_id from public.people where user_id = auth.uid();
  if v_viewer_id is null then return; end if;
  return query
  select d.profile_id, d.public_data
  from private.discover_profiles_impl() d
  where not exists (select 1 from public.likes l where l.from_id = v_viewer_id and l.to_id = d.profile_id)
    and not exists (select 1 from private.profile_passes pp where pp.passer_id = v_viewer_id and pp.passed_id = d.profile_id)
  order by pg_catalog.md5(d.profile_id::text || ':' || v_viewer_id::text)
  limit p_limit;
end;
$function$;

create or replace function public.list_recommendation_candidates(p_limit integer default 100)
returns table(profile_id bigint, public_data jsonb)
language sql stable security definer set search_path to ''
as $function$
  select * from private.list_recommendation_candidates_impl(p_limit);
$function$;

revoke all on function public.list_recommendation_candidates(integer) from public, anon;
grant execute on function public.list_recommendation_candidates(integer) to authenticated;
