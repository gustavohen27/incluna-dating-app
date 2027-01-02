-- Ensure publishing sexuality requires an explicit, current consent grant.
-- The initial social migration added the visibility key but missed its consent mapping.
do $fix$
declare
  v_definition text;
  v_old text := $old$            when 'lifestyle.religion' then 'religion'
            else null$old$;
  v_new text := $new$            when 'lifestyle.religion' then 'religion'
            when 'basics.sexuality' then 'sexuality'
            else null$new$;
begin
  select pg_get_functiondef('private.update_my_visibility(jsonb)'::regprocedure)
    into v_definition;

  if position('when ''basics.sexuality'' then ''sexuality''' in v_definition) = 0 then
    if position(v_old in v_definition) = 0 then
      raise exception 'Could not locate the optional-field consent mapping';
    end if;
    v_definition := replace(v_definition, v_old, v_new);
    execute v_definition;
  end if;

  select pg_get_functiondef('private.update_my_visibility(jsonb)'::regprocedure)
    into v_definition;
  if position('when ''basics.sexuality'' then ''sexuality''' in v_definition) = 0
     or position('when ''sexuality'' then profile_data ->> ''Sexuality''' in v_definition) = 0 then
    raise exception 'Sexuality visibility is not fully protected by consent validation';
  end if;
end;
$fix$;
