-- Translate the user-facing signup validation message without changing validation behavior.
CREATE OR REPLACE FUNCTION public.incluna_before_user_created(event jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path TO 'pg_catalog'
AS $function$
DECLARE
    metadata jsonb;
BEGIN
    metadata := coalesce(event -> 'user' -> 'user_metadata', '{}'::jsonb);

    IF metadata ->> 'adult_declaration' IS DISTINCT FROM 'true'
       OR metadata ->> 'terms_accepted' IS DISTINCT FROM 'true'
       OR metadata ->> 'privacy_accepted' IS DISTINCT FROM 'true'
       OR nullif(trim(metadata ->> 'terms_version'), '') IS DISTINCT FROM '2026-12-terms-2'
       OR nullif(trim(metadata ->> 'privacy_version'), '') IS DISTINCT FROM '2026-12-privacy-2'
    THEN
        RETURN jsonb_build_object(
            'error',
            jsonb_build_object(
                'http_code', 400,
                'message', 'Please confirm that you are an adult and accept the current versions of the Terms of Use and Privacy Policy.'
            )
        );
    END IF;

    RETURN '{}'::jsonb;
END;
$function$;
