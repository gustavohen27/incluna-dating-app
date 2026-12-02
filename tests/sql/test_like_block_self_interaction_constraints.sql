-- Verifies that a profile cannot like or block itself.
-- Run against a disposable/test database with at least one public.people row.
begin;

do $$
declare
  test_profile_id bigint;
  rejected boolean;
begin
  select id into test_profile_id
  from public.people
  order by id
  limit 1;

  if test_profile_id is null then
    raise exception 'Test requires at least one profile in public.people';
  end if;

  rejected := false;
  begin
    insert into public.likes (from_id, to_id)
    values (test_profile_id, test_profile_id);
  exception when check_violation then
    rejected := true;
  end;
  if not rejected then
    raise exception 'Self-like was not rejected';
  end if;

  rejected := false;
  begin
    insert into public.blocks (blocker_id, blocked_id)
    values (test_profile_id, test_profile_id);
  exception when check_violation then
    rejected := true;
  end;
  if not rejected then
    raise exception 'Self-block was not rejected';
  end if;
end;
$$;

rollback;
