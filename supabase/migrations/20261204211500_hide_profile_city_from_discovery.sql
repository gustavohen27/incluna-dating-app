-- Stop exposing profile city/state through any discovery-derived public profile projection.
-- The private coordinates and city/state remain stored for distance calculation and
-- the profile owner's own location controls. Only approximate distance is returned.

do $migration$
declare
  v_definition text;
  v_old text := $old$                    ('City', 'basics.city'),
$old$;
  v_new text := '';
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

  v_definition := replace(v_definition, v_old, v_new);
  execute v_definition;
end;
$migration$;
