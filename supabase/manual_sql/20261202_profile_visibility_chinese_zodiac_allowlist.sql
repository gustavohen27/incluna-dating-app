-- Incluna: allow visibility changes for the Chinese zodiac profile field.
-- Root cause found in PostgreSQL logs: save_my_profile_changes failed inside
-- private.update_my_visibility with "Unknown profile field ID".
-- The frontend already exposes lifestyle.chinese_zodiac, but this visibility
-- allowlist did not include it. This patch changes only that allowlist entry.
-- Manual SQL patch; do not execute until reviewed and approved.
-- Safe to re-run: skips replacement when the new fragment is already present.

do $$
declare
    function_definition text;
    old_fragment text;
    new_fragment text;
begin
    select pg_get_functiondef(
        'private.update_my_visibility(jsonb)'::regprocedure
    )
    into function_definition;

    old_fragment := $old$'lifestyle.smoke',
            'lifestyle.zodiac'
        )$old$;
    new_fragment := $new$'lifestyle.smoke',
            'lifestyle.zodiac',
            'lifestyle.chinese_zodiac'
        )$new$;

    if position(new_fragment in function_definition) = 0 then
        if position(old_fragment in function_definition) = 0 then
            raise exception 'Expected profile visibility allowlist fragment was not found';
        end if;
        function_definition := replace(function_definition, old_fragment, new_fragment);
        execute function_definition;
    end if;
end;
$$;
