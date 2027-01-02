-- Add sexuality to discovery filters and rely on the accepted Terms of Use
-- rather than a separate sexuality-specific consent ledger event.
do $migration$
declare
  v_definition text;
  v_old text;
  v_new text;
  v_count integer;
begin
  select pg_get_functiondef('private.discover_profiles_filtered_impl(jsonb,text)'::regprocedure)
    into v_definition;

  v_old := $old$when 'basics.relationship_type' then 'Relationship type'$old$;
  v_new := $new$when 'basics.relationship_type' then 'Relationship type'
      when 'basics.sexuality' then 'Sexuality'$new$;
  select length(v_definition) - length(replace(v_definition, v_old, '')) into v_count;
  if v_count = 0 then
    raise exception 'Could not locate discovery filter mappings for sexuality';
  end if;
  v_definition := replace(v_definition, v_old, v_new);
  execute v_definition;

  select pg_get_functiondef('private.update_my_visibility(jsonb)'::regprocedure)
    into v_definition;
  v_old := $old$            when 'basics.sexuality' then 'sexuality'
$old$;
  if position(v_old in v_definition) > 0 then
    v_definition := replace(v_definition, v_old, '');
    execute v_definition;
  end if;

  select pg_get_functiondef('private.set_my_profile_sexuality_impl(text,boolean,text)'::regprocedure)
    into v_definition;
  v_old := $old$     or p_version is distinct from '2026-12-sexuality-1' then
$old$;
  if position(v_old in v_definition) > 0 then
    v_definition := replace(v_definition, v_old, $new$ then
$new$);
  end if;
  v_definition := replace(
    v_definition,
    $old$    perform private.record_profile_consent('sexuality', false, null);
$old$,
    ''
  );
  v_definition := replace(
    v_definition,
    $old$  perform private.record_profile_consent('sexuality', true, p_version);
$old$,
    ''
  );
  execute v_definition;
end;
$migration$;
