-- Expose the Chinese zodiac only when the profile owner made it public,
-- and allow the same field to be used as a discovery filter.
do $$
declare
  v_definition text;
  v_original text;
  v_token text := '(''Zodiac'', ''lifestyle.zodiac'')';
  v_filter_token text := 'when ''lifestyle.zodiac'' then ''Zodiac''';
begin
  select pg_catalog.pg_get_functiondef(p.oid)
    into v_definition
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'private'
    and p.proname = 'discover_profiles_impl'
    and pg_catalog.pg_get_function_identity_arguments(p.oid) = '';

  if v_definition is null then
    raise exception 'private.discover_profiles_impl() was not found';
  end if;

  if (length(v_definition) - length(replace(v_definition, v_token, ''))) / length(v_token) <> 1 then
    raise exception 'Unexpected Chinese zodiac projection patch target count';
  end if;

  v_original := v_definition;
  v_definition := replace(
    v_definition,
    v_token,
    v_token || E',\n                    (''Chinese zodiac'', ''lifestyle.chinese_zodiac'')'
  );

  if v_definition = v_original then
    raise exception 'Chinese zodiac projection patch did not change the function';
  end if;
  execute v_definition;

  select pg_catalog.pg_get_functiondef(p.oid)
    into v_definition
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'private'
    and p.proname = 'discover_profiles_filtered_impl'
    and pg_catalog.pg_get_function_identity_arguments(p.oid) = 'p_filters jsonb, p_mode text';

  if v_definition is null then
    raise exception 'private.discover_profiles_filtered_impl(jsonb, text) was not found';
  end if;

  if (length(v_definition) - length(replace(v_definition, v_filter_token, ''))) / length(v_filter_token) <> 3 then
    raise exception 'Unexpected Chinese zodiac filter patch target count';
  end if;

  v_original := v_definition;
  v_definition := replace(
    v_definition,
    v_filter_token,
    v_filter_token || E'\n      when ''lifestyle.chinese_zodiac'' then ''Chinese zodiac'''
  );

  if v_definition = v_original then
    raise exception 'Chinese zodiac filter patch did not change the function';
  end if;
  execute v_definition;
end;
$$;
