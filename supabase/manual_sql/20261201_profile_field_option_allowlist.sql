-- Incluna: synchronize profile-field option allowlists with the deployed editor.
-- This is a manual SQL patch, not a Supabase migration-history entry.
-- The equivalent change was applied and verified in production on 2026-12-01.
-- Safe to re-run: each replacement is skipped when its new fragment is already present.
-- Review before execution in any other environment.

do $$
declare
    function_definition text;
    old_fragment text;
    new_fragment text;
    patched_definition text;
begin
    select pg_get_functiondef(
        'private.update_my_profile_field(text,jsonb)'::regprocedure
    )
    into function_definition;

    -- Add the Chinese zodiac field mapping.
    old_fragment := $old$when 'lifestyle.zodiac' then 'Zodiac'
        else null$old$;
    new_fragment := $new$when 'lifestyle.zodiac' then 'Zodiac'
        when 'lifestyle.chinese_zodiac' then 'Chinese zodiac'
        else null$new$;

    if position(new_fragment in function_definition) = 0 then
        if position(old_fragment in function_definition) = 0 then
            raise exception 'Expected profile field mapping was not found';
        end if;
        function_definition := replace(function_definition, old_fragment, new_fragment);
    end if;

    -- Accept the additional dark-blonde hair-color option.
    old_fragment := $old$array['black','brown','dark-brown','blonde','ginger','grayish','other']$old$;
    new_fragment := $new$array['black','brown','dark-brown','blonde','dark-blonde','ginger','grayish','other']$new$;

    if position(new_fragment in function_definition) = 0 then
        if position(old_fragment in function_definition) = 0 then
            raise exception 'Expected hair-color allowlist was not found';
        end if;
        function_definition := replace(function_definition, old_fragment, new_fragment);
    end if;

    -- Accept the mixed body-type option.
    old_fragment := $old$array['Ectomorph','Mesomorph','Endomorph']$old$;
    new_fragment := $new$array['Ectomorph','Mesomorph','Endomorph','Mixed']$new$;

    if position(new_fragment in function_definition) = 0 then
        if position(old_fragment in function_definition) = 0 then
            raise exception 'Expected body-type allowlist was not found';
        end if;
        function_definition := replace(function_definition, old_fragment, new_fragment);
    end if;

    execute function_definition;
end;
$$;
