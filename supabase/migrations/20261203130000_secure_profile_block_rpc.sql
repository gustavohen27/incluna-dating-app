create or replace function public.block_profile(p_target_profile_id bigint)
returns void language plpgsql security definer set search_path to ''
as $function$
declare
  v_viewer_id bigint;
  v_target_user_id uuid;
  v_one bigint;
  v_two bigint;
begin
  if auth.uid() is null or not private.account_can_write_impl() then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  select id into v_viewer_id from public.people where user_id = auth.uid() for update;
  select user_id into v_target_user_id from public.people where id = p_target_profile_id;
  if v_viewer_id is null or p_target_profile_id is null or p_target_profile_id = v_viewer_id
     or v_target_user_id is null
     or not exists (select 1 from public.account_deletion_state where user_id = v_target_user_id and status = 'active') then
    raise exception 'profile_not_available_to_block' using errcode = '42501';
  end if;
  v_one := least(v_viewer_id, p_target_profile_id);
  v_two := greatest(v_viewer_id, p_target_profile_id);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0));
  insert into public.blocks(blocker_id, blocked_id)
  values (v_viewer_id, p_target_profile_id)
  on conflict (blocker_id, blocked_id) do nothing;
end;
$function$;

revoke insert, delete on public.blocks from authenticated;
revoke all on function public.block_profile(bigint) from public, anon;
grant execute on function public.block_profile(bigint) to authenticated;
