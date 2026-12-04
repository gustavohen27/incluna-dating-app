CREATE OR REPLACE FUNCTION private.pass_profile_impl(p_target_profile_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_viewer_profile_id bigint;
  v_one bigint;
  v_two bigint;
begin
  if auth.uid() is null or not private.account_can_write_impl() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select p.id into v_viewer_profile_id
  from public.people p
  where p.user_id = auth.uid();

  if v_viewer_profile_id is null
     or p_target_profile_id is null
     or p_target_profile_id = v_viewer_profile_id then
    raise exception 'profile_not_available_to_pass' using errcode = '42501';
  end if;

  v_one := least(v_viewer_profile_id, p_target_profile_id);
  v_two := greatest(v_viewer_profile_id, p_target_profile_id);
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0)
  );

  if not private.can_like_profile_impl(p_target_profile_id) then
    raise exception 'profile_not_available_to_pass' using errcode = '42501';
  end if;

  if exists (
    select 1 from public.likes l
    where l.from_id = v_viewer_profile_id
      and l.to_id = p_target_profile_id
  ) then
    raise exception 'profile_already_liked' using errcode = '23505';
  end if;

  insert into private.profile_passes(passer_id, passed_id)
  values (v_viewer_profile_id, p_target_profile_id)
  on conflict (passer_id, passed_id) do nothing;
end;
$function$;

CREATE OR REPLACE FUNCTION private.like_passed_profile_impl(p_target_profile_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_viewer_profile_id bigint;
  v_one bigint;
  v_two bigint;
begin
  if auth.uid() is null or not private.account_can_write_impl() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select p.id into v_viewer_profile_id
  from public.people p
  where p.user_id = auth.uid();

  if v_viewer_profile_id is null
     or p_target_profile_id is null
     or p_target_profile_id = v_viewer_profile_id then
    raise exception 'passed_profile_not_available_to_like' using errcode = '42501';
  end if;

  v_one := least(v_viewer_profile_id, p_target_profile_id);
  v_two := greatest(v_viewer_profile_id, p_target_profile_id);
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0)
  );

  if not exists (
       select 1 from private.profile_passes pp
       where pp.passer_id = v_viewer_profile_id
         and pp.passed_id = p_target_profile_id
     )
     or not private.can_like_profile_impl(p_target_profile_id) then
    raise exception 'passed_profile_not_available_to_like' using errcode = '42501';
  end if;

  insert into public.likes(from_id, to_id)
  values (v_viewer_profile_id, p_target_profile_id)
  on conflict (from_id, to_id) do nothing;

  delete from private.profile_passes
  where passer_id = v_viewer_profile_id
    and passed_id = p_target_profile_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.restore_passed_profile_impl(p_target_profile_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_viewer_profile_id bigint;
  v_one bigint;
  v_two bigint;
begin
  if auth.uid() is null or not private.account_can_write_impl() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;

  select p.id into v_viewer_profile_id
  from public.people p
  where p.user_id = auth.uid();

  if v_viewer_profile_id is null or p_target_profile_id is null then
    raise exception 'profile_not_found' using errcode = '22023';
  end if;

  v_one := least(v_viewer_profile_id, p_target_profile_id);
  v_two := greatest(v_viewer_profile_id, p_target_profile_id);
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0)
  );

  delete from private.profile_passes
  where passer_id = v_viewer_profile_id
    and passed_id = p_target_profile_id;
end;
$function$;
