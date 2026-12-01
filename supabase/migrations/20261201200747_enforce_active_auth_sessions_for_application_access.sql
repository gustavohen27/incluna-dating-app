-- Bind application authorization to a live Supabase Auth session.
-- Access JWTs can remain cryptographically valid after a session is revoked;
-- this check makes application RPCs/RLS reject them immediately.

create or replace function private.session_is_active_impl()
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'private'
as $function$
  select
    auth.uid() is not null
    and coalesce(
      case
        when (auth.jwt() ->> 'session_id') ~
          '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
        then exists (
          select 1
          from auth.sessions s
          where s.id = (auth.jwt() ->> 'session_id')::uuid
            and s.user_id = auth.uid()
            and (s.not_after is null or s.not_after > now())
        )
        else false
      end,
      false
    );
$function$;

create or replace function private.account_can_write_impl()
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'private'
as $function$
  select
    private.session_is_active_impl()
    and exists (
      select 1
      from public.account_deletion_state as state
      where state.user_id = auth.uid()
        and state.status = 'active'
    );
$function$;

create or replace function private.can_view_profile_photo_impl(object_name text)
returns boolean
language sql
stable
security definer
set search_path to 'pg_catalog', 'private'
as $function$
  select private.session_is_active_impl()
    and exists (
        select 1
          from public.account_deletion_state viewer_state
         where viewer_state.user_id = auth.uid()
           and viewer_state.status = 'active'
    )
    and exists (
        select 1
          from public.profile_photos ph
          join public.people owner_profile on owner_profile.id = ph.profile_id
          join public.account_deletion_state owner_state
            on owner_state.user_id = owner_profile.user_id
           and owner_state.status = 'active'
         where ph.path = object_name
           and ph.is_public = true
           and owner_profile.user_id is not null
           and split_part(ph.path, '/', 1) = owner_profile.user_id::text
           and coalesce((
               select ce.granted
                 from private.consent_events ce
                where ce.user_id = owner_profile.user_id
                  and ce.consent_type = 'photos'
                order by ce.id desc
                limit 1
           ), false)
           and not exists (
               select 1
                 from public.people viewer_profile
                 join public.blocks b on (
                     (b.blocker_id = viewer_profile.id and b.blocked_id = owner_profile.id)
                     or
                     (b.blocked_id = viewer_profile.id and b.blocker_id = owner_profile.id)
                 )
                where viewer_profile.user_id = auth.uid()
           )
    );
$function$;

create or replace function private.discover_profiles_impl()
returns table(profile_id bigint, public_data jsonb)
language sql
stable
security definer
set search_path to 'pg_catalog', 'private'
as $function$
    with projected_profiles as (
        select
            p.id as profile_id,
            p.user_id,
            coalesce((
                select jsonb_object_agg(field_map.label, p.data -> field_map.label)
                from (values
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
                where p.data ? field_map.label
                  and p.visibility ->> field_map.field_id = 'public'
            ), '{}'::jsonb) as public_data
        from public.people p
        join public.account_deletion_state owner_state
          on owner_state.user_id = p.user_id
         and owner_state.status = 'active'
        where private.session_is_active_impl()
          and exists (
              select 1
              from public.account_deletion_state viewer_state
              where viewer_state.user_id = auth.uid()
                and viewer_state.status = 'active'
          )
          and p.user_id is not null
          and p.user_id <> auth.uid()
          and not exists (
              select 1
              from public.blocks b
              where
                  (
                      b.blocker_id = (
                          select own.id
                          from public.people own
                          where own.user_id = auth.uid()
                      )
                      and b.blocked_id = p.id
                  )
                  or
                  (
                      b.blocked_id = (
                          select own.id
                          from public.people own
                          where own.user_id = auth.uid()
                      )
                      and b.blocker_id = p.id
                  )
          )
    )
    select projected_profiles.profile_id, projected_profiles.public_data
    from projected_profiles
    where projected_profiles.public_data <> '{}'::jsonb;
$function$;

create or replace function private.hidden_ids_impl()
returns setof bigint
language sql
stable
security definer
set search_path to 'pg_catalog', 'private'
as $function$
    select b.blocked_id
    from public.blocks b
    where private.session_is_active_impl()
      and exists (
          select 1
          from public.account_deletion_state state
          where state.user_id = auth.uid()
            and state.status = 'active'
      )
      and b.blocker_id = (
          select p.id
          from public.people p
          where p.user_id = auth.uid()
      )
    union
    select b.blocker_id
    from public.blocks b
    where private.session_is_active_impl()
      and exists (
          select 1
          from public.account_deletion_state state
          where state.user_id = auth.uid()
            and state.status = 'active'
      )
      and b.blocked_id = (
          select p.id
          from public.people p
          where p.user_id = auth.uid()
      );
$function$;
