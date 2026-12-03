-- Expose the Chinese zodiac only when the profile owner made it public,
-- and allow the same field to be used as a discovery filter.
do $$
declare
  v_definition text;
  v_original text;
  v_token text := '(''Zodiac'', ''lifestyle.zodiac'')';
  v_filter_token text := 'when ''lifestyle.zodiac'' then ''Zodiac''';
  v_old_count integer;
  v_new_count integer;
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

  v_old_count := (length(v_definition) - length(replace(v_definition, v_token, ''))) / length(v_token);
  v_new_count := (length(v_definition) - length(replace(v_definition, '(''Chinese zodiac'', ''lifestyle.chinese_zodiac'')', ''))) / length('(''Chinese zodiac'', ''lifestyle.chinese_zodiac'')');

  if v_old_count = 1 and v_new_count = 0 then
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
  elsif not (v_old_count = 1 and v_new_count = 1) then
    raise exception 'Unexpected Chinese zodiac projection mapping state';
  end if;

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

  v_old_count := (length(v_definition) - length(replace(v_definition, v_filter_token, ''))) / length(v_filter_token);
  v_new_count := (length(v_definition) - length(replace(v_definition, 'when ''lifestyle.chinese_zodiac'' then ''Chinese zodiac''', ''))) / length('when ''lifestyle.chinese_zodiac'' then ''Chinese zodiac''');

  if v_old_count = 3 and v_new_count = 0 then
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
  elsif not (v_old_count = 3 and v_new_count = 3) then
    raise exception 'Unexpected Chinese zodiac filter mapping state';
  end if;
end;
$$;
