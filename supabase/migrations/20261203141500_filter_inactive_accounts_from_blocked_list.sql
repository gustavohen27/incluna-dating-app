create or replace function private.list_my_blocked_profiles_impl()
returns table(profile_id bigint, public_data jsonb, blocked_at timestamptz)
language sql stable security definer set search_path to ''
as $function$
  select target.id,
    coalesce((
      select jsonb_object_agg(field_map.label, target.data -> field_map.label)
      from (values ('Name', 'basics.display_name'), ('Age', 'basics.age'), ('City', 'basics.city')) as field_map(label, field_id)
      where target.data ? field_map.label and target.visibility ->> field_map.field_id = 'public'
    ), '{}'::jsonb),
    b.created_at
  from public.people viewer
  join public.blocks b on b.blocker_id = viewer.id
  join public.people target on target.id = b.blocked_id
  join public.account_deletion_state target_state on target_state.user_id = target.user_id and target_state.status = 'active'
  where viewer.user_id = auth.uid() and private.account_can_write_impl()
  order by b.created_at desc, target.id;
$function$;
