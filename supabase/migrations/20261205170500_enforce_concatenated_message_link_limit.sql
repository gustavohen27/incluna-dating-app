create or replace function private.enforce_message_link_limits()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_link_count integer;
  v_index integer;
  v_start integer;
  v_next integer;
  v_link text;
  v_parts text[];
begin
  -- Count every HTTP(S) scheme, including URLs pasted consecutively without
  -- whitespace. The send_message_impl check remains as an early validation;
  -- this trigger is the database-level backstop.
  v_link_count := pg_catalog.regexp_count(new.body, '(?i)https?://');

  if v_link_count > 3 then
    raise exception 'too_many_message_links' using errcode = '22023';
  end if;

  for v_index in 1..v_link_count loop
    v_start := pg_catalog.regexp_instr(new.body, '(?i)https?://', 1, v_index);
    v_next := pg_catalog.regexp_instr(new.body, '(?i)https?://', 1, v_index + 1);

    if v_next = 0 then
      v_next := char_length(new.body) + 1;
    end if;

    v_link := substring(new.body from v_start for v_next - v_start);
    v_parts := pg_catalog.regexp_match(v_link, '(?i)^(https?://[^[:space:]<>]+)');

    if v_parts is not null then
      v_link := v_parts[1];
      if octet_length(v_link) > 2048
         or v_link ~* '^https?://[^/?#@[:space:]<>]+@' then
        raise exception 'invalid_message_link' using errcode = '22023';
      end if;
    end if;
  end loop;

  return new;
end;
$function$;

revoke all on function private.enforce_message_link_limits() from public, anon, authenticated;

drop trigger if exists enforce_message_link_limits on public.messages;
create trigger enforce_message_link_limits
before insert or update of body on public.messages
for each row execute function private.enforce_message_link_limits();