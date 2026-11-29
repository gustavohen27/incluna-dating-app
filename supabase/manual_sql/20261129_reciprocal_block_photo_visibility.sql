-- Incluna: reciprocal block enforcement for profile discovery and Storage photos.
-- Applied to production on 2026-11-29.
-- Existing signatures, SECURITY DEFINER, search_path, and authenticated EXECUTE grants are preserved.
-- A profile is discoverable only while its account state is active.
-- A public photo is readable only when neither participant has blocked the other.

begin;

create or replace function public.can_view_profile_photo(object_name text)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
    select
        auth.uid() is not null
        and exists (
            select 1
            from public.profile_photos ph
            join public.people owner_profile
                on owner_profile.id = ph.profile_id
            join public.account_deletion_state owner_state
                on owner_state.user_id = owner_profile.user_id
               and owner_state.status = 'active'
            where ph.path = object_name
              and ph.is_public = true
              and owner_profile.user_id is not null
              and split_part(ph.path, '/', 1) = owner_profile.user_id::text
              and not exists (
                  select 1
                  from public.people viewer_profile
                  join public.blocks b
                    on (
                        (b.blocker_id = viewer_profile.id and b.blocked_id = owner_profile.id)
                        or
                        (b.blocked_id = viewer_profile.id and b.blocker_id = owner_profile.id)
                    )
                  where viewer_profile.user_id = auth.uid()
              )
        );
$function$;

create or replace function public.discover_profiles()
returns table(profile_id bigint, public_data jsonb)
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
    with projected_profiles as (
        select
            p.id as profile_id,
            p.user_id,
            coalesce(
                (
                    select jsonb_object_agg(
                        field_map.label,
                        p.data -> field_map.label
                    )
                    from (
                        values
                            ('Name', 'basics.display_name'),
                            ('Age', 'basics.age'),
                            ('City', 'basics.city'),
                            ('Looking for', 'basics.looking_for'),
                            ('Relationship status', 'basics.relationship_status'),
                            ('Relationship type', 'basics.relationship_type'),
                            ('Gender', 'basics.gender'),
                            ('Interested in', 'basics.interested_in'),
                            ('MBTI', 'personality.mbti'),
                            ('Enneagram', 'personality.enneagram'),
                            ('Socionics', 'personality.socionics'),
                            ('Alignment', 'personality.alignment'),
                            ('Instinctual Variant', 'personality.instinctual_variant'),
                            ('Tritype', 'personality.tritype'),
                            ('Temperaments', 'personality.temperaments'),
                            ('Big 5 (SLOAN)', 'personality.big_five_sloan'),
                            ('Classic Jungian', 'personality.classic_jungian'),
                            ('Big 5 Extraversion', 'personality.big_five_extraversion'),
                            ('Big 5 Neuroticism', 'personality.big_five_neuroticism'),
                            ('Big 5 Conscientiousness', 'personality.big_five_conscientiousness'),
                            ('Big 5 Agreeableness', 'personality.big_five_agreeableness'),
                            ('Big 5 Openness', 'personality.big_five_openness'),
                            ('Hair color', 'appearance.hair_color'),
                            ('Hair type', 'appearance.hair_type'),
                            ('Body type', 'appearance.body_type'),
                            ('Body shape', 'appearance.body_shape'),
                            ('Nose type', 'appearance.nose_type'),
                            ('Eye shape', 'appearance.eye_shape'),
                            ('Eye color', 'appearance.eye_color'),
                            ('Face shape', 'appearance.face_shape'),
                            ('Gym', 'lifestyle.gym'),
                            ('Children', 'lifestyle.children'),
                            ('Religion', 'lifestyle.religion'),
                            ('Education level', 'lifestyle.education_level'),
                            ('Drink', 'lifestyle.drink'),
                            ('Smoke', 'lifestyle.smoke'),
                            ('Zodiac', 'lifestyle.zodiac')
                    ) as field_map(label, field_id)
                    where
                        p.data ? field_map.label
                        and p.visibility ->> field_map.field_id = 'public'
                ),
                '{}'::jsonb
            ) as public_data
        from public.people as p
        join public.account_deletion_state owner_state
          on owner_state.user_id = p.user_id
         and owner_state.status = 'active'
        where
            auth.uid() is not null
            and p.user_id is not null
            and p.user_id <> auth.uid()
            and not exists (
                select 1
                from public.blocks as b
                where
                    (
                        b.blocker_id = (
                            select own.id
                            from public.people as own
                            where own.user_id = auth.uid()
                        )
                        and b.blocked_id = p.id
                    )
                    or
                    (
                        b.blocked_id = (
                            select own.id
                            from public.people as own
                            where own.user_id = auth.uid()
                        )
                        and b.blocker_id = p.id
                    )
            )
    )
    select profile_id, public_data
    from projected_profiles
    where public_data <> '{}'::jsonb;
$function$;

create or replace function public.discover_profile_photos()
returns table(profile_id bigint, photo_path text)
language sql
stable
security definer
set search_path to 'pg_catalog', 'public'
as $function$
    select
        discovered.profile_id,
        ph.path as photo_path
    from public.discover_profiles() as discovered
    join public.profile_photos as ph
        on ph.profile_id = discovered.profile_id
    join public.people as p
        on p.id = ph.profile_id
    join public.account_deletion_state owner_state
        on owner_state.user_id = p.user_id
       and owner_state.status = 'active'
    where
        auth.uid() is not null
        and ph.is_public = true
        and p.user_id is not null
        and split_part(ph.path, '/', 1) = p.user_id::text;
$function$;

commit;

-- Validation performed in a transaction and rolled back:
-- 1. An unblocked active profile and public photo are discoverable/readable.
-- 2. Viewer -> owner block hides the profile and denies photo access.
-- 3. Owner -> viewer block also hides the profile and denies photo access.
-- 4. Account status 'deleting' hides the profile and denies photo access.
-- 5. Restoring 'active' restores visibility when no block exists.
-- Synthetic rows and state changes were rolled back; no real account was modified.
