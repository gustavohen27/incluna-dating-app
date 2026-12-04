-- Hide city/state from all public profile projections.
-- Keep the owner's private location record and coordinates for distance calculations
-- and for the owner to manage their own saved location.
--
-- Existing test profiles have their public profile City field and its visibility
-- setting removed. No profile, account, photo, or private location is deleted.

do $migration$
declare
  v_definition text;
  v_old text := $old$                    ('City', 'basics.city'),
$old$;
begin
  select pg_catalog.pg_get_functiondef(
    'private.discover_profiles_impl()'::regprocedure
  ) into v_definition;

  if v_definition is null then
    raise exception 'private.discover_profiles_impl() was not found';
  end if;

  if position(v_old in v_definition) = 0 then
    raise exception 'Expected City projection mapping was not found; migration aborted';
  end if;

  if position(v_old in substring(v_definition from position(v_old in v_definition) + length(v_old))) > 0 then
    raise exception 'City projection mapping appeared more than once; migration aborted';
  end if;

  v_definition := replace(v_definition, v_old, '');
  execute v_definition;
end;
$migration$;

do $migration$
declare
  v_definition text;
  v_old text := $old$      when 'basics.city' then 'City'
$old$;
begin
  select pg_catalog.pg_get_functiondef(
    'private.discover_profiles_filtered_impl(jsonb,text)'::regprocedure
  ) into v_definition;

  if v_definition is null then
    raise exception 'private.discover_profiles_filtered_impl(jsonb,text) was not found';
  end if;

  if position(v_old in v_definition) = 0 then
    raise exception 'Expected City filter mapping was not found; migration aborted';
  end if;

  v_definition := replace(v_definition, v_old, '');
  execute v_definition;
end;
$migration$;

update public.people
set
  data = coalesce(data, '{}'::jsonb) - 'City',
  visibility = coalesce(visibility, '{}'::jsonb) - 'basics.city'
where coalesce(data, '{}'::jsonb) ? 'City'
   or coalesce(visibility, '{}'::jsonb) ? 'basics.city';
