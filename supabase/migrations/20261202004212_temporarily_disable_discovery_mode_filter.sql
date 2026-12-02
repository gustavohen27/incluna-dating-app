-- Temporarily keep discovery mode validation but do not filter candidates by mode.
-- This is a bridge until the Friendship/Romance selector is implemented in the UI.
-- All existing profile eligibility, session, privacy, block, and user-selected filters remain active.

do $migration$
declare
  v_definition text;
  v_old text := $old$
  where
    (
      not (candidate.public_data ? 'Looking for')
      or (
        p_mode = 'friendship'
        and candidate.public_data->>'Looking for' in ('friendship', 'mutual connection')
      )
      or (
        p_mode = 'romance'
        and candidate.public_data->>'Looking for' in ('life partner', 'marriage', 'dating', 'mutual connection')
      )
    )
    and (
$old$;
begin
  select pg_get_functiondef(
    'private.discover_profiles_filtered_impl(jsonb,text)'::regprocedure
  ) into v_definition;

  if position(v_old in v_definition) = 0 then
    raise exception 'Expected discovery mode predicate was not found; migration aborted';
  end if;

  if position(v_old in substring(v_definition from position(v_old in v_definition) + length(v_old))) > 0 then
    raise exception 'Discovery mode predicate appeared more than once; migration aborted';
  end if;

  v_definition := replace(v_definition, v_old, $new$
  where
    true
    and (
$new$);

  execute v_definition;
end;
$migration$;
