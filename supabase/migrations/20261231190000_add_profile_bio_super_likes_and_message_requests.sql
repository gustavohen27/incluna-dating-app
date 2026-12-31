-- Incluna pre-launch profile and social interaction foundations.
-- All client writes go through authenticated RPCs; direct table access remains revoked.

-- City is optional because location can be removed at any time. Sexuality is
-- intentionally excluded from the generic field editor and uses the consent RPC below.
do $migration$
declare v_definition text;
begin
  select pg_get_functiondef('private.update_my_profile_field(text,jsonb)'::regprocedure)
    into v_definition;
  v_definition := replace(
    v_definition,
    $old$        'basics.city',$old$,
    $new$$new$
  );
  execute v_definition;
end;
$migration$;

-- Extend all explicit public profile projections with the newly approved fields.
do $projection$
declare r record; v_definition text; v_updated text;
begin
  for r in
    select p.oid
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and p.prosrc like '%jsonb_object_agg%'
      and p.prosrc like '%basics.display_name%'
      and p.prosrc like '%basics.age%'
  loop
    v_definition := pg_get_functiondef(r.oid);
    v_updated := regexp_replace(
      v_definition,
      $pattern$('Age'\s*,\s*'basics\.age')$pattern$,
      $replacement$\1, ('Sexuality', 'basics.sexuality'), ('Bio', 'profile.bio'), ('Verified', 'profile.verified')$replacement$,
      'g'
    );
    if v_updated <> v_definition then execute v_updated; end if;
  end loop;
end;
$projection$;

-- Sexuality is sensitive profile data and follows the existing explicit-consent ledger.
alter table private.consent_events
  drop constraint if exists consent_events_consent_type_check;
alter table private.consent_events
  add constraint consent_events_consent_type_check check (
    consent_type in (
      'adult_declaration', 'terms', 'privacy',
      'gender', 'interested_in', 'religion', 'photos', 'sexuality'
    )
  );

do $consent$
declare v_definition text;
begin
  select pg_get_functiondef('private.record_profile_consent(text,boolean,text)'::regprocedure)
    into v_definition;
  v_definition := replace(
    v_definition,
    $old$    elsif p_consent_type = 'religion' then
        field_name := 'Religion';
        field_id := 'lifestyle.religion';
    else$old$,
    $new$    elsif p_consent_type = 'religion' then
        field_name := 'Religion';
        field_id := 'lifestyle.religion';
    elsif p_consent_type = 'sexuality' then
        field_name := 'Sexuality';
        field_id := 'basics.sexuality';
    else$new$
  );
  if position('field_id := ''basics.sexuality''' in v_definition) = 0 then
    raise exception 'Could not extend the profile consent RPC for sexuality';
  end if;
  execute v_definition;
end;
$consent$;

-- The public/private visibility RPC also enforces the sexuality consent ledger.
do $visibility$
declare v_definition text;
begin
  select pg_get_functiondef('private.update_my_visibility(jsonb)'::regprocedure)
    into v_definition;
  v_definition := replace(
    v_definition,
    $old$            'basics.interested_in',$old$,
    $new$            'basics.interested_in',
            'basics.sexuality',$new$
  );
  v_definition := replace(
    v_definition,
    $old$            when 'basics.interested_in' then 'interested_in'
            else null$new$,
    $new$            when 'basics.interested_in' then 'interested_in'
            when 'basics.sexuality' then 'sexuality'
            else null$new$
  );
  v_definition := replace(
    v_definition,
    $old$                when 'religion' then profile_data ->> 'Religion'$old$,
    $new$                when 'religion' then profile_data ->> 'Religion'
                when 'sexuality' then profile_data ->> 'Sexuality'$new$
  );
  if position('basics.sexuality' in v_definition) = 0
     or position('when ''sexuality'' then profile_data' in v_definition) = 0 then
    raise exception 'Could not extend profile visibility validation for sexuality';
  end if;
  execute v_definition;
end;
$visibility$;

create or replace function private.set_my_profile_sexuality_impl(
  p_value text,
  p_granted boolean,
  p_version text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare v_user_id uuid := auth.uid(); v_value text := btrim(coalesce(p_value, ''));
begin
  if v_user_id is null or not public.account_can_write()
     or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  if p_granted is null then raise exception 'Consent decision is required' using errcode = '22023'; end if;
  if not p_granted then
    perform private.record_profile_consent('sexuality', false, null);
    return;
  end if;
  if v_value not in ('heterosexual','homosexual','bisexual','pansexual','asexual','other')
     or nullif(btrim(coalesce(p_version, '')), '') is null then
    raise exception 'Invalid sexuality or missing consent version' using errcode = '22023';
  end if;
  update public.people
    set data = jsonb_set(coalesce(data, '{}'::jsonb), '{Sexuality}', to_jsonb(v_value), true),
        visibility = coalesce(visibility, '{}'::jsonb) || jsonb_build_object('basics.sexuality', 'private')
    where user_id = v_user_id;
  if not found then raise exception 'Profile not found' using errcode = 'P0002'; end if;
  perform private.record_profile_consent('sexuality', true, p_version);
end;
$function$;
revoke all on function private.set_my_profile_sexuality_impl(text,boolean,text) from public, anon, authenticated;

create or replace function public.set_my_profile_sexuality(
  p_value text,
  p_granted boolean,
  p_version text default null
)
returns void
language sql
security invoker
set search_path = ''
as $function$
  select private.set_my_profile_sexuality_impl(p_value, p_granted, p_version);
$function$;
revoke all on function public.set_my_profile_sexuality(text,boolean,text) from public, anon;
grant execute on function public.set_my_profile_sexuality(text,boolean,text) to authenticated;

-- Bio is stored in the existing people.data JSON document and is private by default.
create or replace function private.update_my_profile_bio_impl(p_bio text, p_is_public boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_bio text := replace(replace(btrim(coalesce(p_bio, '')), E'\r\n', E'\n'), E'\r', E'\n');
begin
  if v_user_id is null or not public.account_can_write()
     or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  if char_length(v_bio) > 500
     or replace(replace(v_bio, E'\n', ''), E'\t', '') ~ '[[:cntrl:]]'
     or p_is_public is null then
    raise exception 'Invalid profile bio' using errcode = '22023';
  end if;

  update public.people
  set data = case when v_bio = '' then coalesce(data, '{}'::jsonb) - 'Bio'
                  else jsonb_set(coalesce(data, '{}'::jsonb), '{Bio}', to_jsonb(v_bio), true) end,
      visibility = case when v_bio = '' then coalesce(visibility, '{}'::jsonb) - 'profile.bio'
                        else coalesce(visibility, '{}'::jsonb) || jsonb_build_object('profile.bio', case when p_is_public then 'public' else 'private' end) end
  where user_id = v_user_id;
  if not found then raise exception 'Profile not found' using errcode = 'P0002'; end if;
end;
$function$;
revoke all on function private.update_my_profile_bio_impl(text, boolean) from public, anon, authenticated;

create or replace function public.update_my_profile_bio(p_bio text, p_is_public boolean)
returns void
language sql
security invoker
set search_path = ''
as $function$
  select private.update_my_profile_bio_impl(p_bio, p_is_public);
$function$;
revoke all on function public.update_my_profile_bio(text, boolean) from public, anon;
grant execute on function public.update_my_profile_bio(text, boolean) to authenticated;

-- Return only the bio explicitly made public, after rechecking the viewer's
-- active session, discoverability, relationship and block state server-side.
create or replace function private.get_visible_profile_bio_impl(p_profile_id bigint)
returns text
language sql
stable
security definer
set search_path = ''
as $function$
  select case when target.visibility ->> 'profile.bio' = 'public'
    then target.data ->> 'Bio' else null end
  from public.people viewer
  join public.people target on target.id = p_profile_id
  join public.account_deletion_state target_state on target_state.user_id = target.user_id and target_state.status = 'active'
  where viewer.user_id = auth.uid()
    and p_profile_id <> viewer.id
    and private.session_is_active_impl()
    and public.account_can_write()
    and (
      private.profile_is_discoverable_impl(target.id)
      or exists (select 1 from public.likes l where
        (l.from_id = viewer.id and l.to_id = target.id)
        or (l.from_id = target.id and l.to_id = viewer.id))
    )
    and not exists (select 1 from public.blocks b where
      (b.blocker_id = viewer.id and b.blocked_id = target.id)
      or (b.blocker_id = target.id and b.blocked_id = viewer.id));
$function$;
revoke all on function private.get_visible_profile_bio_impl(bigint) from public, anon, authenticated;

create or replace function public.get_visible_profile_bio(p_profile_id bigint)
returns text
language sql
stable
security invoker
set search_path = ''
as $function$
  select private.get_visible_profile_bio_impl(p_profile_id);
$function$;
revoke all on function public.get_visible_profile_bio(bigint) from public, anon;
grant execute on function public.get_visible_profile_bio(bigint) to authenticated;

-- Clear both the private precise location and the legacy display city field.
create or replace function private.remove_my_profile_location_impl()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare v_user_id uuid := auth.uid(); v_profile_id bigint;
begin
  if v_user_id is null or not public.account_can_write()
     or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  select id into v_profile_id from public.people where user_id = v_user_id for update;
  if v_profile_id is null then raise exception 'Profile not found' using errcode = 'P0002'; end if;
  delete from private.profile_locations location where location.profile_id = v_profile_id;
  update public.people
  set data = coalesce(data, '{}'::jsonb) - 'City',
      visibility = coalesce(visibility, '{}'::jsonb) - 'basics.city'
  where user_id = v_user_id;
end;
$function$;
revoke all on function private.remove_my_profile_location_impl() from public, anon, authenticated;

create or replace function public.remove_my_profile_location()
returns void
language sql
security invoker
set search_path = ''
as $function$
  select private.remove_my_profile_location_impl();
$function$;
revoke all on function public.remove_my_profile_location() from public, anon;
grant execute on function public.remove_my_profile_location() to authenticated;

-- Super Likes: wallet and immutable ledger are intentionally server-managed.
create table if not exists public.super_like_wallets (
  profile_id bigint primary key references public.people(id) on delete cascade,
  balance integer not null default 3 check (balance >= 0 and balance <= 100000),
  updated_at timestamptz not null default clock_timestamp()
);
create table if not exists public.super_like_transactions (
  id bigint generated always as identity primary key,
  profile_id bigint not null references public.people(id) on delete cascade,
  amount integer not null,
  kind text not null check (kind in ('welcome','purchase','spend','refund','admin_adjustment')),
  external_reference text,
  created_at timestamptz not null default clock_timestamp(),
  constraint super_like_transaction_amount check (amount <> 0)
);
create unique index if not exists super_like_purchase_reference_uidx
  on public.super_like_transactions(profile_id, external_reference)
  where external_reference is not null;
create table if not exists public.super_likes (
  from_profile_id bigint not null references public.people(id) on delete cascade,
  to_profile_id bigint not null references public.people(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key (from_profile_id, to_profile_id),
  constraint super_likes_not_self check (from_profile_id <> to_profile_id)
);
create index if not exists super_likes_target_recent_idx
  on public.super_likes(to_profile_id, created_at desc);
alter table public.super_like_wallets enable row level security;
alter table public.super_like_transactions enable row level security;
alter table public.super_likes enable row level security;
revoke all on public.super_like_wallets, public.super_like_transactions, public.super_likes from public, anon, authenticated;

create or replace function private.send_super_like_impl(p_target_profile_id bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_sender bigint;
  v_locked_sender bigint;
  v_target_user_id uuid;
  v_one bigint;
  v_two bigint;
  v_balance integer;
begin
  if auth.uid() is null or not public.account_can_write() or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  if p_target_profile_id is null or p_target_profile_id < 1 then
    raise exception 'Invalid profile' using errcode = '22023';
  end if;

  select id into v_sender from public.people where user_id = auth.uid();
  select user_id into v_target_user_id from public.people where id = p_target_profile_id;
  if v_sender is null or v_target_user_id is null or v_sender = p_target_profile_id then
    raise exception 'Invalid target profile' using errcode = '22023';
  end if;

  v_one := least(v_sender, p_target_profile_id);
  v_two := greatest(v_sender, p_target_profile_id);
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0)
  );

  select id into v_locked_sender
  from public.people
  where id = v_sender and user_id = auth.uid()
  for update;
  if v_locked_sender is null or not public.account_can_write() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;

  if not exists (
    select 1 from public.people target
    join public.account_deletion_state state on state.user_id = target.user_id
    where target.id = p_target_profile_id and state.status = 'active'
  ) then
    raise exception 'Profile unavailable' using errcode = '42501';
  end if;

  if (
       not private.profile_is_discoverable_impl(p_target_profile_id)
       and not exists (select 1 from public.likes l where
         (l.from_id = v_sender and l.to_id = p_target_profile_id)
         or (l.from_id = p_target_profile_id and l.to_id = v_sender))
     )
     or exists (select 1 from public.blocks b where
       (b.blocker_id = v_sender and b.blocked_id = p_target_profile_id)
       or (b.blocker_id = p_target_profile_id and b.blocked_id = v_sender)) then
    raise exception 'Profile unavailable' using errcode = '42501';
  end if;

  insert into public.super_like_wallets(profile_id) values (v_sender)
    on conflict (profile_id) do nothing;
  select balance into v_balance from public.super_like_wallets where profile_id = v_sender for update;
  if v_balance < 1 then raise exception 'No Super Likes available' using errcode = 'P0001'; end if;
  if exists (select 1 from public.super_likes where from_profile_id = v_sender and to_profile_id = p_target_profile_id) then
    raise exception 'Super Like already sent' using errcode = '23505';
  end if;
  update public.super_like_wallets set balance = balance - 1, updated_at = clock_timestamp() where profile_id = v_sender;
  insert into public.super_like_transactions(profile_id, amount, kind) values (v_sender, -1, 'spend');
  insert into public.super_likes(from_profile_id, to_profile_id) values (v_sender, p_target_profile_id);
  insert into public.likes(from_id, to_id) values (v_sender, p_target_profile_id)
    on conflict (from_id, to_id) do nothing;
  return v_balance - 1;
end;
$function$;
revoke all on function private.send_super_like_impl(bigint) from public, anon, authenticated;

create or replace function public.send_super_like(p_target_profile_id bigint)
returns integer
language sql
security invoker
set search_path = ''
as $function$
  select private.send_super_like_impl(p_target_profile_id);
$function$;
revoke all on function public.send_super_like(bigint) from public, anon;
grant execute on function public.send_super_like(bigint) to authenticated;

create or replace function private.list_my_super_likes_impl()
returns table(profile_id bigint, public_data jsonb, created_at timestamptz, remaining integer)
language sql
stable
security definer
set search_path = ''
as $function$
  select target.id,
    jsonb_strip_nulls(jsonb_build_object(
      'Name', case when target.visibility ->> 'basics.display_name' = 'public' then target.data -> 'Name' end,
      'Age', case when target.visibility ->> 'basics.age' = 'public' then target.data -> 'Age' end
    )),
    sent.created_at,
    coalesce(wallet.balance, 3)
  from public.people viewer
  join public.super_likes sent on sent.from_profile_id = viewer.id
  join public.people target on target.id = sent.to_profile_id
  join public.account_deletion_state target_state on target_state.user_id = target.user_id and target_state.status = 'active'
  left join public.super_like_wallets wallet on wallet.profile_id = viewer.id
  where viewer.user_id = auth.uid()
    and private.session_is_active_impl()
    and public.account_can_write()
    and not exists (select 1 from public.blocks b where
      (b.blocker_id = viewer.id and b.blocked_id = target.id)
      or (b.blocker_id = target.id and b.blocked_id = viewer.id))
  order by sent.created_at desc;
$function$;
revoke all on function private.list_my_super_likes_impl() from public, anon, authenticated;

create or replace function public.list_my_super_likes()
returns table(profile_id bigint, public_data jsonb, created_at timestamptz, remaining integer)
language sql
stable
security invoker
set search_path = ''
as $function$
  select * from private.list_my_super_likes_impl();
$function$;
revoke all on function public.list_my_super_likes() from public, anon;
grant execute on function public.list_my_super_likes() to authenticated;

-- Message requests provide a controlled first-contact path without opening chat
-- until the recipient explicitly accepts. No direct table access is granted.
create table if not exists public.message_requests (
  id uuid primary key default gen_random_uuid(),
  sender_profile_id bigint not null references public.people(id) on delete cascade,
  recipient_profile_id bigint not null references public.people(id) on delete cascade,
  initial_message text not null,
  status text not null default 'pending' check (status in ('pending','accepted','declined','cancelled')),
  created_at timestamptz not null default clock_timestamp(),
  responded_at timestamptz,
  constraint message_requests_distinct_profiles check (sender_profile_id <> recipient_profile_id),
  constraint message_requests_body_length check (char_length(initial_message) between 1 and 4000)
);
create unique index if not exists message_requests_one_pending_pair_uidx
  on public.message_requests(sender_profile_id, recipient_profile_id) where status = 'pending';
create index if not exists message_requests_recipient_recent_idx
  on public.message_requests(recipient_profile_id, created_at desc) where status = 'pending';
alter table public.message_requests enable row level security;
revoke all on public.message_requests from public, anon, authenticated;

-- Accepted requests are an alternate authorization basis for a chat, alongside mutual likes.
do $migration$
declare v_definition text;
begin
  select pg_get_functiondef('private.can_access_conversation_impl(uuid)'::regprocedure) into v_definition;
  v_definition := replace(
    v_definition,
    $old$and exists (select 1 from public.likes l where l.from_id = c.participant_one_id and l.to_id = c.participant_two_id)
        and exists (select 1 from public.likes l where l.from_id = c.participant_two_id and l.to_id = c.participant_one_id)$old$,
    'and (
          (exists (select 1 from public.likes l where l.from_id = c.participant_one_id and l.to_id = c.participant_two_id)
           and exists (select 1 from public.likes l where l.from_id = c.participant_two_id and l.to_id = c.participant_one_id))
          or exists (select 1 from public.message_requests r where r.status = ''accepted''
            and ((r.sender_profile_id = c.participant_one_id and r.recipient_profile_id = c.participant_two_id)
              or (r.sender_profile_id = c.participant_two_id and r.recipient_profile_id = c.participant_one_id)))
        )'
  );
  if position('message_requests' in v_definition) = 0 then
    raise exception 'Could not extend conversation access for accepted message requests';
  end if;
  execute v_definition;
end;
$migration$;

-- The message send RPC repeats the mutual-like authorization check. Extend that
-- check too, otherwise accepted message requests would open an empty chat only.
do $send_message$
declare v_definition text;
begin
  select pg_get_functiondef('private.send_message_impl(uuid,text,uuid)'::regprocedure)
    into v_definition;
  v_definition := replace(
    v_definition,
    $old$     or not exists (select 1 from public.likes as l where l.from_id = v_one and l.to_id = v_two)
     or not exists (select 1 from public.likes as l where l.from_id = v_two and l.to_id = v_one)$old$,
    $new$     or not (
       (exists (select 1 from public.likes as l where l.from_id = v_one and l.to_id = v_two)
        and exists (select 1 from public.likes as l where l.from_id = v_two and l.to_id = v_one))
       or exists (select 1 from public.message_requests as r
         where r.status = 'accepted'
           and ((r.sender_profile_id = v_one and r.recipient_profile_id = v_two)
             or (r.sender_profile_id = v_two and r.recipient_profile_id = v_one)))
     )$new$
  );
  if position('message_requests' in v_definition) = 0 then
    raise exception 'Could not extend message authorization for accepted requests';
  end if;
  execute v_definition;
end;
$send_message$;

create or replace function private.create_message_request_impl(p_target_profile_id bigint, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_sender bigint;
  v_target_user_id uuid;
  v_one bigint;
  v_two bigint;
  v_body text;
  v_request_id uuid;
begin
  if auth.uid() is null or not public.account_can_write() or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  v_body := regexp_replace(coalesce(p_body, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g');
  if char_length(v_body) < 1 or char_length(v_body) > 4000
     or translate(v_body, E'\t\n\r', '') ~ '[[:cntrl:]]' then
    raise exception 'Invalid message body' using errcode = '22023';
  end if;

  select id into v_sender from public.people where user_id = auth.uid();
  select user_id into v_target_user_id from public.people where id = p_target_profile_id;
  if v_sender is null or p_target_profile_id is null or v_target_user_id is null or v_sender = p_target_profile_id then
    raise exception 'Invalid target profile' using errcode = '22023';
  end if;

  v_one := least(v_sender, p_target_profile_id);
  v_two := greatest(v_sender, p_target_profile_id);
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0)
  );

  if not public.account_can_write() or not private.session_is_active_impl()
     or not exists (
       select 1 from public.people target
       join public.account_deletion_state state on state.user_id = target.user_id
       where target.id = p_target_profile_id and state.status = 'active'
     ) then
    raise exception 'Profile unavailable' using errcode = '42501';
  end if;

  if (
       not private.profile_is_discoverable_impl(p_target_profile_id)
       and not exists (select 1 from public.likes l where
         (l.from_id = v_sender and l.to_id = p_target_profile_id)
         or (l.from_id = p_target_profile_id and l.to_id = v_sender))
     )
     or exists (select 1 from public.blocks b where
       (b.blocker_id = v_sender and b.blocked_id = p_target_profile_id)
       or (b.blocker_id = p_target_profile_id and b.blocked_id = v_sender)) then
    raise exception 'Profile unavailable' using errcode = '42501';
  end if;

  if exists (select 1 from public.conversations c where
    c.status = 'active' and c.participant_one_id = v_one
    and c.participant_two_id = v_two
    and private.can_access_conversation_impl(c.id)) then
    raise exception 'Already connected. Open the existing conversation.' using errcode = '23505';
  end if;
  if (select count(*) from public.message_requests r where r.sender_profile_id = v_sender
      and r.created_at > clock_timestamp() - interval '24 hours') >= 20 then
    raise exception 'Message request daily limit reached' using errcode = 'P0001';
  end if;
  insert into public.message_requests(sender_profile_id, recipient_profile_id, initial_message)
  values (v_sender, p_target_profile_id, v_body)
  on conflict (sender_profile_id, recipient_profile_id) where status = 'pending'
  do update set initial_message = excluded.initial_message, created_at = clock_timestamp()
  returning id into v_request_id;
  return v_request_id;
end;
$function$;
revoke all on function private.create_message_request_impl(bigint,text) from public, anon, authenticated;

create or replace function public.create_message_request(p_target_profile_id bigint, p_body text)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.create_message_request_impl(p_target_profile_id, p_body);
$function$;
revoke all on function public.create_message_request(bigint,text) from public, anon;
grant execute on function public.create_message_request(bigint,text) to authenticated;

create or replace function private.get_profile_for_message_request_impl(p_profile_id bigint)
returns table(profile_id bigint, public_data jsonb)
language sql
stable
security definer
set search_path = ''
as $function$
  select target.id,
    jsonb_strip_nulls(jsonb_build_object(
      'Name', case when target.visibility ->> 'basics.display_name' = 'public' then target.data -> 'Name' end,
      'Age', case when target.visibility ->> 'basics.age' = 'public' then target.data -> 'Age' end,
      'Bio', case when target.visibility ->> 'profile.bio' = 'public' then target.data -> 'Bio' end,
      'Sexuality', case when target.visibility ->> 'basics.sexuality' = 'public' then target.data -> 'Sexuality' end,
      'Verified', case when target.visibility ->> 'profile.verified' = 'public' then target.data -> 'Verified' end
    ))
  from public.people viewer
  join public.people target on target.id = p_profile_id
  join public.account_deletion_state target_state on target_state.user_id = target.user_id and target_state.status = 'active'
  where viewer.user_id = auth.uid()
    and target.id <> viewer.id
    and private.session_is_active_impl()
    and public.account_can_write()
    and (
      private.profile_is_discoverable_impl(target.id)
      or exists (select 1 from public.likes l where
        (l.from_id = viewer.id and l.to_id = target.id)
        or (l.from_id = target.id and l.to_id = viewer.id))
    )
    and not exists (select 1 from public.blocks b where
      (b.blocker_id = viewer.id and b.blocked_id = target.id)
      or (b.blocker_id = target.id and b.blocked_id = viewer.id));
$function$;
revoke all on function private.get_profile_for_message_request_impl(bigint) from public, anon, authenticated;

create or replace function public.get_profile_for_message_request(p_profile_id bigint)
returns table(profile_id bigint, public_data jsonb)
language sql
stable
security invoker
set search_path = ''
as $function$
  select * from private.get_profile_for_message_request_impl(p_profile_id);
$function$;
revoke all on function public.get_profile_for_message_request(bigint) from public, anon;
grant execute on function public.get_profile_for_message_request(bigint) to authenticated;

create or replace function private.list_my_message_requests_impl()
returns table(request_id uuid, other_profile_id bigint, other_public_data jsonb, initial_message text, created_at timestamptz, direction text)
language sql
stable
security definer
set search_path = ''
as $function$
  select r.id, other.id,
    jsonb_strip_nulls(jsonb_build_object(
      'Name', case when other.visibility ->> 'basics.display_name' = 'public' then other.data -> 'Name' end,
      'Age', case when other.visibility ->> 'basics.age' = 'public' then other.data -> 'Age' end
    )),
    r.initial_message, r.created_at,
    case when r.recipient_profile_id = viewer.id then 'incoming' else 'outgoing' end
  from public.people viewer
  join public.message_requests r on viewer.id = r.recipient_profile_id or viewer.id = r.sender_profile_id
  join public.people other on other.id = case when viewer.id = r.recipient_profile_id then r.sender_profile_id else r.recipient_profile_id end
  join public.account_deletion_state other_state on other_state.user_id = other.user_id and other_state.status = 'active'
  where viewer.user_id = auth.uid() and r.status = 'pending'
    and private.session_is_active_impl() and public.account_can_write()
    and not exists (select 1 from public.blocks b where
      (b.blocker_id = viewer.id and b.blocked_id = other.id)
      or (b.blocker_id = other.id and b.blocked_id = viewer.id))
  order by r.created_at desc;
$function$;
revoke all on function private.list_my_message_requests_impl() from public, anon, authenticated;

create or replace function public.list_my_message_requests()
returns table(request_id uuid, other_profile_id bigint, other_public_data jsonb, initial_message text, created_at timestamptz, direction text)
language sql
stable
security invoker
set search_path = ''
as $function$
  select * from private.list_my_message_requests_impl();
$function$;
revoke all on function public.list_my_message_requests() from public, anon;
grant execute on function public.list_my_message_requests() to authenticated;

create or replace function private.respond_to_message_request_impl(p_request_id uuid, p_accept boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_viewer bigint;
  v_request public.message_requests%rowtype;
  v_one bigint;
  v_two bigint;
  v_conversation uuid;
begin
  if auth.uid() is null or not public.account_can_write() or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  select id into v_viewer from public.people where user_id = auth.uid();
  select * into v_request from public.message_requests
  where id = p_request_id and recipient_profile_id = v_viewer and status = 'pending';
  if not found then raise exception 'Request unavailable' using errcode = '42501'; end if;

  v_one := least(v_viewer, v_request.sender_profile_id);
  v_two := greatest(v_viewer, v_request.sender_profile_id);
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_one::text || ':' || v_two::text, 0)
  );

  select * into v_request from public.message_requests
  where id = p_request_id and recipient_profile_id = v_viewer and status = 'pending'
  for update;
  if not found then raise exception 'Request unavailable' using errcode = '42501'; end if;

  if not public.account_can_write() or not private.session_is_active_impl()
     or not exists (
       select 1 from public.people sender
       join public.account_deletion_state state on state.user_id = sender.user_id
       where sender.id = v_request.sender_profile_id and state.status = 'active'
     )
     or exists (select 1 from public.blocks b where
       (b.blocker_id = v_viewer and b.blocked_id = v_request.sender_profile_id)
       or (b.blocker_id = v_request.sender_profile_id and b.blocked_id = v_viewer)) then
    raise exception 'Request unavailable' using errcode = '42501';
  end if;

  if not p_accept then
    update public.message_requests set status = 'declined', responded_at = clock_timestamp() where id = p_request_id;
    return null;
  end if;

  insert into public.conversations(participant_one_id, participant_two_id)
  values (v_one, v_two)
  on conflict (participant_one_id, participant_two_id) where status = 'active' do nothing;
  select id into v_conversation from public.conversations
  where participant_one_id = v_one and participant_two_id = v_two and status = 'active'
  order by created_at desc limit 1;
  update public.message_requests set status = 'accepted', responded_at = clock_timestamp() where id = p_request_id;
  insert into public.messages(conversation_id, sender_profile_id, body)
  values (v_conversation, v_request.sender_profile_id, v_request.initial_message);
  return v_conversation;
end;
$function$;
revoke all on function private.respond_to_message_request_impl(uuid,boolean) from public, anon, authenticated;

create or replace function public.respond_to_message_request(p_request_id uuid, p_accept boolean)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.respond_to_message_request_impl(p_request_id, p_accept);
$function$;
revoke all on function public.respond_to_message_request(uuid,boolean) from public, anon;
grant execute on function public.respond_to_message_request(uuid,boolean) to authenticated;do $migration$
declare v_definition text;
begin
  select pg_get_functiondef('private.update_my_profile_field(text,jsonb)'::regprocedure)
    into v_definition;
  v_definition := replace(
    v_definition,
    $old$when 'basics.relationship_type' then 'Relationship type'$old$,
    $new$when 'basics.relationship_type' then 'Relationship type'
        when 'basics.sexuality' then 'Sexuality'$new$
  );
  v_definition := replace(
    v_definition,
    $old$when 'basics.relationship_type' then array['monogamous','open-relationship','polygamous']$old$,
    $new$when 'basics.relationship_type' then array['monogamous','open-relationship','polygamous']
            when 'basics.sexuality' then array['heterosexual','homosexual','bisexual','pansexual','asexual','other']$new$
  );
  if position('basics.sexuality' in v_definition) = 0 then
    raise exception 'Could not extend the existing profile field validator for sexuality';
  end if;
  execute v_definition;
end;
$migration$;

-- Bio is stored in the existing people.data JSON document and is private by default.
create or replace function private.update_my_profile_bio_impl(p_bio text, p_is_public boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_bio text := btrim(coalesce(p_bio, ''));
begin
  if v_user_id is null or not public.account_can_write()
     or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  if char_length(v_bio) > 500
     or v_bio ~ '[[:cntrl:]]'
     or p_is_public is null then
    raise exception 'Invalid profile bio' using errcode = '22023';
  end if;

  update public.people
  set data = case when v_bio = '' then coalesce(data, '{}'::jsonb) - 'Bio'
                  else jsonb_set(coalesce(data, '{}'::jsonb), '{Bio}', to_jsonb(v_bio), true) end,
      visibility = case when v_bio = '' then coalesce(visibility, '{}'::jsonb) - 'profile.bio'
                        else coalesce(visibility, '{}'::jsonb) || jsonb_build_object('profile.bio', case when p_is_public then 'public' else 'private' end) end
  where user_id = v_user_id;
  if not found then raise exception 'Profile not found' using errcode = 'P0002'; end if;
end;
$function$;
revoke all on function private.update_my_profile_bio_impl(text, boolean) from public, anon, authenticated;

create or replace function public.update_my_profile_bio(p_bio text, p_is_public boolean)
returns void
language sql
security invoker
set search_path = ''
as $function$
  select private.update_my_profile_bio_impl(p_bio, p_is_public);
$function$;
revoke all on function public.update_my_profile_bio(text, boolean) from public, anon;
grant execute on function public.update_my_profile_bio(text, boolean) to authenticated;

-- Return only the bio explicitly made public, after rechecking the viewer's
-- active session, discoverability, relationship and block state server-side.
create or replace function private.get_visible_profile_bio_impl(p_profile_id bigint)
returns text
language sql
stable
security definer
set search_path = ''
as $function$
  select case when target.visibility ->> 'profile.bio' = 'public'
    then target.data ->> 'Bio' else null end
  from public.people viewer
  join public.people target on target.id = p_profile_id
  join public.account_deletion_state target_state on target_state.user_id = target.user_id and target_state.status = 'active'
  where viewer.user_id = auth.uid()
    and p_profile_id <> viewer.id
    and private.session_is_active_impl()
    and public.account_can_write()
    and (
      private.profile_is_discoverable_impl(target.id)
      or exists (select 1 from public.likes l where
        (l.from_id = viewer.id and l.to_id = target.id)
        or (l.from_id = target.id and l.to_id = viewer.id))
    )
    and not exists (select 1 from public.blocks b where
      (b.blocker_id = viewer.id and b.blocked_id = target.id)
      or (b.blocker_id = target.id and b.blocked_id = viewer.id));
$function$;
revoke all on function private.get_visible_profile_bio_impl(bigint) from public, anon, authenticated;

create or replace function public.get_visible_profile_bio(p_profile_id bigint)
returns text
language sql
stable
security invoker
set search_path = ''
as $function$
  select private.get_visible_profile_bio_impl(p_profile_id);
$function$;
revoke all on function public.get_visible_profile_bio(bigint) from public, anon;
grant execute on function public.get_visible_profile_bio(bigint) to authenticated;

-- Clear both the private precise location and the legacy display city field.
create or replace function private.remove_my_profile_location_impl()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare v_user_id uuid := auth.uid();
begin
  if v_user_id is null or not public.account_can_write()
     or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  delete from private.profile_locations location
  using public.people person
  where person.user_id = v_user_id and location.profile_id = person.id;
  update public.people
  set data = coalesce(data, '{}'::jsonb) - 'City',
      visibility = coalesce(visibility, '{}'::jsonb) - 'basics.city'
  where user_id = v_user_id;
end;
$function$;
revoke all on function private.remove_my_profile_location_impl() from public, anon, authenticated;

create or replace function public.remove_my_profile_location()
returns void
language sql
security invoker
set search_path = ''
as $function$
  select private.remove_my_profile_location_impl();
$function$;
revoke all on function public.remove_my_profile_location() from public, anon;
grant execute on function public.remove_my_profile_location() to authenticated;

-- Super Likes: wallet and immutable ledger are intentionally server-managed.
create table if not exists public.super_like_wallets (
  profile_id bigint primary key references public.people(id) on delete cascade,
  balance integer not null default 3 check (balance >= 0 and balance <= 100000),
  updated_at timestamptz not null default clock_timestamp()
);
create table if not exists public.super_like_transactions (
  id bigint generated always as identity primary key,
  profile_id bigint not null references public.people(id) on delete cascade,
  amount integer not null,
  kind text not null check (kind in ('welcome','purchase','spend','refund','admin_adjustment')),
  external_reference text,
  created_at timestamptz not null default clock_timestamp(),
  constraint super_like_transaction_amount check (amount <> 0)
);
create unique index if not exists super_like_purchase_reference_uidx
  on public.super_like_transactions(profile_id, external_reference)
  where external_reference is not null;
create table if not exists public.super_likes (
  from_profile_id bigint not null references public.people(id) on delete cascade,
  to_profile_id bigint not null references public.people(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key (from_profile_id, to_profile_id),
  constraint super_likes_not_self check (from_profile_id <> to_profile_id)
);
create index if not exists super_likes_target_recent_idx
  on public.super_likes(to_profile_id, created_at desc);
alter table public.super_like_wallets enable row level security;
alter table public.super_like_transactions enable row level security;
alter table public.super_likes enable row level security;
revoke all on public.super_like_wallets, public.super_like_transactions, public.super_likes from public, anon, authenticated;

create or replace function private.send_super_like_impl(p_target_profile_id bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare v_sender bigint; v_balance integer;
begin
  if auth.uid() is null or not public.account_can_write() or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  if p_target_profile_id is null or p_target_profile_id < 1 then
    raise exception 'Invalid profile' using errcode = '22023';
  end if;
  select id into v_sender from public.people where user_id = auth.uid() for update;
  if v_sender is null or v_sender = p_target_profile_id then
    raise exception 'Invalid target profile' using errcode = '22023';
  end if;
  if not private.profile_is_discoverable_impl(p_target_profile_id)
     or exists (select 1 from public.blocks b where
       (b.blocker_id = v_sender and b.blocked_id = p_target_profile_id)
       or (b.blocker_id = p_target_profile_id and b.blocked_id = v_sender)) then
    raise exception 'Profile unavailable' using errcode = '42501';
  end if;
  insert into public.super_like_wallets(profile_id) values (v_sender)
    on conflict (profile_id) do nothing;
  select balance into v_balance from public.super_like_wallets where profile_id = v_sender for update;
  if v_balance < 1 then raise exception 'No Super Likes available' using errcode = 'P0001'; end if;
  if exists (select 1 from public.super_likes where from_profile_id = v_sender and to_profile_id = p_target_profile_id) then
    raise exception 'Super Like already sent' using errcode = '23505';
  end if;
  update public.super_like_wallets set balance = balance - 1, updated_at = clock_timestamp() where profile_id = v_sender;
  insert into public.super_like_transactions(profile_id, amount, kind) values (v_sender, -1, 'spend');
  insert into public.super_likes(from_profile_id, to_profile_id) values (v_sender, p_target_profile_id);
  insert into public.likes(from_id, to_id) values (v_sender, p_target_profile_id)
    on conflict (from_id, to_id) do nothing;
  return v_balance - 1;
end;
$function$;
revoke all on function private.send_super_like_impl(bigint) from public, anon, authenticated;

create or replace function public.send_super_like(p_target_profile_id bigint)
returns integer
language sql
security invoker
set search_path = ''
as $function$
  select private.send_super_like_impl(p_target_profile_id);
$function$;
revoke all on function public.send_super_like(bigint) from public, anon;
grant execute on function public.send_super_like(bigint) to authenticated;

create or replace function private.list_my_super_likes_impl()
returns table(profile_id bigint, public_data jsonb, created_at timestamptz, remaining integer)
language sql
stable
security definer
set search_path = ''
as $function$
  select target.id,
    jsonb_strip_nulls(jsonb_build_object(
      'Name', case when target.visibility ->> 'basics.display_name' = 'public' then target.data -> 'Name' end,
      'Age', case when target.visibility ->> 'basics.age' = 'public' then target.data -> 'Age' end
    )),
    sent.created_at,
    coalesce(wallet.balance, 3)
  from public.people viewer
  join public.super_likes sent on sent.from_profile_id = viewer.id
  join public.people target on target.id = sent.to_profile_id
  left join public.super_like_wallets wallet on wallet.profile_id = viewer.id
  where viewer.user_id = auth.uid()
    and private.session_is_active_impl()
    and public.account_can_write()
    and not exists (select 1 from public.blocks b where
      (b.blocker_id = viewer.id and b.blocked_id = target.id)
      or (b.blocker_id = target.id and b.blocked_id = viewer.id))
  order by sent.created_at desc;
$function$;
revoke all on function private.list_my_super_likes_impl() from public, anon, authenticated;

create or replace function public.list_my_super_likes()
returns table(profile_id bigint, public_data jsonb, created_at timestamptz, remaining integer)
language sql
stable
security invoker
set search_path = ''
as $function$
  select * from private.list_my_super_likes_impl();
$function$;
revoke all on function public.list_my_super_likes() from public, anon;
grant execute on function public.list_my_super_likes() to authenticated;

-- Message requests provide a controlled first-contact path without opening chat
-- until the recipient explicitly accepts. No direct table access is granted.
create table if not exists public.message_requests (
  id uuid primary key default gen_random_uuid(),
  sender_profile_id bigint not null references public.people(id) on delete cascade,
  recipient_profile_id bigint not null references public.people(id) on delete cascade,
  initial_message text not null,
  status text not null default 'pending' check (status in ('pending','accepted','declined','cancelled')),
  created_at timestamptz not null default clock_timestamp(),
  responded_at timestamptz,
  constraint message_requests_distinct_profiles check (sender_profile_id <> recipient_profile_id),
  constraint message_requests_body_length check (char_length(initial_message) between 1 and 4000)
);
create unique index if not exists message_requests_one_pending_pair_uidx
  on public.message_requests(sender_profile_id, recipient_profile_id) where status = 'pending';
create index if not exists message_requests_recipient_recent_idx
  on public.message_requests(recipient_profile_id, created_at desc) where status = 'pending';
alter table public.message_requests enable row level security;
revoke all on public.message_requests from public, anon, authenticated;

-- Accepted requests are an alternate authorization basis for a chat, alongside mutual likes.
do $migration$
declare v_definition text;
begin
  select pg_get_functiondef('private.can_access_conversation_impl(uuid)'::regprocedure) into v_definition;
  v_definition := replace(
    v_definition,
    'and exists (select 1 from public.likes l where l.from_id = c.participant_one_id and l.to_id = c.participant_two_id)
        and exists (select 1 from public.likes l where l.from_id = c.participant_two_id and l.to_id = c.participant_one_id)',
    'and (
          (exists (select 1 from public.likes l where l.from_id = c.participant_one_id and l.to_id = c.participant_two_id)
           and exists (select 1 from public.likes l where l.from_id = c.participant_two_id and l.to_id = c.participant_one_id))
          or exists (select 1 from public.message_requests r where r.status = ''accepted''
            and ((r.sender_profile_id = c.participant_one_id and r.recipient_profile_id = c.participant_two_id)
              or (r.sender_profile_id = c.participant_two_id and r.recipient_profile_id = c.participant_one_id)))
        )'
  );
  execute v_definition;
end;
$migration$;

create or replace function private.create_message_request_impl(p_target_profile_id bigint, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare v_sender bigint; v_body text := btrim(coalesce(p_body, '')); v_request_id uuid;
begin
  if auth.uid() is null or not public.account_can_write() or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 4000 or v_body ~ '[[:cntrl:]]' then
    raise exception 'Invalid message body' using errcode = '22023';
  end if;
  select id into v_sender from public.people where user_id = auth.uid();
  if v_sender is null or p_target_profile_id is null or v_sender = p_target_profile_id then
    raise exception 'Invalid target profile' using errcode = '22023';
  end if;
  if not private.profile_is_discoverable_impl(p_target_profile_id)
     or exists (select 1 from public.blocks b where
       (b.blocker_id = v_sender and b.blocked_id = p_target_profile_id)
       or (b.blocker_id = p_target_profile_id and b.blocked_id = v_sender)) then
    raise exception 'Profile unavailable' using errcode = '42501';
  end if;
  if exists (select 1 from public.conversations c where
    c.status = 'active' and c.participant_one_id = least(v_sender,p_target_profile_id)
    and c.participant_two_id = greatest(v_sender,p_target_profile_id)
    and private.can_access_conversation_impl(c.id)) then
    raise exception 'Already connected. Open the existing conversation.' using errcode = '23505';
  end if;
  if (select count(*) from public.message_requests r where r.sender_profile_id = v_sender
      and r.created_at > clock_timestamp() - interval '24 hours') >= 20 then
    raise exception 'Message request daily limit reached' using errcode = 'P0001';
  end if;
  insert into public.message_requests(sender_profile_id, recipient_profile_id, initial_message)
  values (v_sender, p_target_profile_id, v_body)
  on conflict (sender_profile_id, recipient_profile_id) where status = 'pending'
  do update set initial_message = excluded.initial_message, created_at = clock_timestamp()
  returning id into v_request_id;
  return v_request_id;
end;
$function$;
revoke all on function private.create_message_request_impl(bigint,text) from public, anon, authenticated;

create or replace function public.create_message_request(p_target_profile_id bigint, p_body text)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.create_message_request_impl(p_target_profile_id, p_body);
$function$;
revoke all on function public.create_message_request(bigint,text) from public, anon;
grant execute on function public.create_message_request(bigint,text) to authenticated;

create or replace function private.list_my_message_requests_impl()
returns table(request_id uuid, other_profile_id bigint, other_public_data jsonb, initial_message text, created_at timestamptz, direction text)
language sql
stable
security definer
set search_path = ''
as $function$
  select r.id, other.id,
    jsonb_strip_nulls(jsonb_build_object(
      'Name', case when other.visibility ->> 'basics.display_name' = 'public' then other.data -> 'Name' end,
      'Age', case when other.visibility ->> 'basics.age' = 'public' then other.data -> 'Age' end
    )),
    r.initial_message, r.created_at,
    case when r.recipient_profile_id = viewer.id then 'incoming' else 'outgoing' end
  from public.people viewer
  join public.message_requests r on viewer.id = r.recipient_profile_id or viewer.id = r.sender_profile_id
  join public.people other on other.id = case when viewer.id = r.recipient_profile_id then r.sender_profile_id else r.recipient_profile_id end
  where viewer.user_id = auth.uid() and r.status = 'pending'
    and private.session_is_active_impl() and public.account_can_write()
    and not exists (select 1 from public.blocks b where
      (b.blocker_id = viewer.id and b.blocked_id = other.id)
      or (b.blocker_id = other.id and b.blocked_id = viewer.id))
  order by r.created_at desc;
$function$;
revoke all on function private.list_my_message_requests_impl() from public, anon, authenticated;

create or replace function public.list_my_message_requests()
returns table(request_id uuid, other_profile_id bigint, other_public_data jsonb, initial_message text, created_at timestamptz, direction text)
language sql
stable
security invoker
set search_path = ''
as $function$
  select * from private.list_my_message_requests_impl();
$function$;
revoke all on function public.list_my_message_requests() from public, anon;
grant execute on function public.list_my_message_requests() to authenticated;

create or replace function private.respond_to_message_request_impl(p_request_id uuid, p_accept boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare v_viewer bigint; v_request public.message_requests%rowtype; v_one bigint; v_two bigint; v_conversation uuid;
begin
  if auth.uid() is null or not public.account_can_write() or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  select id into v_viewer from public.people where user_id = auth.uid();
  select * into v_request from public.message_requests where id = p_request_id
    and recipient_profile_id = v_viewer and status = 'pending' for update;
  if not found then raise exception 'Request unavailable' using errcode = '42501'; end if;
  if exists (select 1 from public.blocks b where
      (b.blocker_id = v_viewer and b.blocked_id = v_request.sender_profile_id)
      or (b.blocker_id = v_request.sender_profile_id and b.blocked_id = v_viewer)) then
    raise exception 'Request unavailable' using errcode = '42501';
  end if;
  if not p_accept then
    update public.message_requests set status = 'declined', responded_at = clock_timestamp() where id = p_request_id;
    return null;
  end if;
  v_one := least(v_viewer, v_request.sender_profile_id);
  v_two := greatest(v_viewer, v_request.sender_profile_id);
  insert into public.conversations(participant_one_id, participant_two_id)
  values (v_one, v_two)
  on conflict (participant_one_id, participant_two_id) where status = 'active' do nothing;
  select id into v_conversation from public.conversations
  where participant_one_id = v_one and participant_two_id = v_two and status = 'active'
  order by created_at desc limit 1;
  update public.message_requests set status = 'accepted', responded_at = clock_timestamp() where id = p_request_id;
  insert into public.messages(conversation_id, sender_profile_id, body)
  values (v_conversation, v_request.sender_profile_id, v_request.initial_message);
  return v_conversation;
end;
$function$;
revoke all on function private.respond_to_message_request_impl(uuid,boolean) from public, anon, authenticated;

create or replace function public.respond_to_message_request(p_request_id uuid, p_accept boolean)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.respond_to_message_request_impl(p_request_id, p_accept);
$function$;
revoke all on function public.respond_to_message_request(uuid,boolean) from public, anon;
grant execute on function public.respond_to_message_request(uuid,boolean) to authenticated;


create or replace function private.get_my_super_like_balance_impl()
returns integer
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(
    (select wallet.balance
     from public.super_like_wallets wallet
     join public.people person on person.id = wallet.profile_id
     where person.user_id = auth.uid()),
    3
  )
  where auth.uid() is not null
    and private.session_is_active_impl()
    and public.account_can_write();
$function$;
revoke all on function private.get_my_super_like_balance_impl() from public, anon, authenticated;

create or replace function public.get_my_super_like_balance()
returns integer
language sql
stable
security invoker
set search_path = ''
as $function$
  select private.get_my_super_like_balance_impl();
$function$;
revoke all on function public.get_my_super_like_balance() from public, anon;
grant execute on function public.get_my_super_like_balance() to authenticated;


-- Email verification is mirrored into a minimal profile flag. The only writer
-- checks auth.users for the caller's own confirmed address; clients cannot set it.
alter table public.people
  add column if not exists is_verified boolean not null default false;

create or replace function private.sync_my_profile_email_verification_impl()
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_is_verified boolean;
begin
  if v_user_id is null or not public.account_can_write() or not private.session_is_active_impl() then
    raise exception 'Active authenticated session required' using errcode = '42501';
  end if;
  select email_confirmed_at is not null
    into v_is_verified
    from auth.users
    where id = v_user_id;
  if not found then
    raise exception 'Authenticated user not found' using errcode = 'P0002';
  end if;
  update public.people
    set is_verified = coalesce(v_is_verified, false),
        data = jsonb_set(coalesce(data, '{}'::jsonb), '{Verified}', to_jsonb(coalesce(v_is_verified, false)), true),
        visibility = coalesce(visibility, '{}'::jsonb) || jsonb_build_object('profile.verified', 'public')
    where user_id = v_user_id;
  return coalesce(v_is_verified, false);
end;
$function$;
revoke all on function private.sync_my_profile_email_verification_impl() from public, anon, authenticated;

create or replace function public.sync_my_profile_email_verification()
returns boolean
language sql
security invoker
set search_path = ''
as $function$
  select private.sync_my_profile_email_verification_impl();
$function$;
revoke all on function public.sync_my_profile_email_verification() from public, anon;
grant execute on function public.sync_my_profile_email_verification() to authenticated;

create or replace function private.get_public_profile_verification_impl(p_profile_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select target.is_verified
  from public.people viewer
  join public.people target on target.id = p_profile_id
  join public.account_deletion_state target_state on target_state.user_id = target.user_id and target_state.status = 'active'
  where viewer.user_id = auth.uid()
    and p_profile_id <> viewer.id
    and private.session_is_active_impl()
    and public.account_can_write()
    and (
      private.profile_is_discoverable_impl(target.id)
      or exists (select 1 from public.likes l where
        (l.from_id = viewer.id and l.to_id = target.id)
        or (l.from_id = target.id and l.to_id = viewer.id))
    )
    and not exists (select 1 from public.blocks b where
      (b.blocker_id = viewer.id and b.blocked_id = target.id)
      or (b.blocker_id = target.id and b.blocked_id = viewer.id));
$function$;
revoke all on function private.get_public_profile_verification_impl(bigint) from public, anon, authenticated;

create or replace function public.get_public_profile_verification(p_profile_id bigint)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $function$
  select private.get_public_profile_verification_impl(p_profile_id);
$function$;
revoke all on function public.get_public_profile_verification(bigint) from public, anon;
grant execute on function public.get_public_profile_verification(bigint) to authenticated;

-- Public wrappers are invoker functions, so authenticated callers need EXECUTE
-- on the private SECURITY DEFINER implementation they delegate to.
grant usage on schema private to authenticated;
grant execute on function private.update_my_profile_bio_impl(text, boolean) to authenticated;
grant execute on function private.get_visible_profile_bio_impl(bigint) to authenticated;
grant execute on function private.remove_my_profile_location_impl() to authenticated;
grant execute on function private.send_super_like_impl(bigint) to authenticated;
grant execute on function private.list_my_super_likes_impl() to authenticated;
grant execute on function private.get_my_super_like_balance_impl() to authenticated;
grant execute on function private.create_message_request_impl(bigint, text) to authenticated;
grant execute on function private.list_my_message_requests_impl() to authenticated;
grant execute on function private.respond_to_message_request_impl(uuid, boolean) to authenticated;
grant execute on function private.sync_my_profile_email_verification_impl() to authenticated;
grant execute on function private.get_public_profile_verification_impl(bigint) to authenticated;

grant execute on function private.set_my_profile_sexuality_impl(text, boolean, text) to authenticated;


-- A wallet-opening grant is recorded in the same immutable ledger as later purchases.
create or replace function private.record_super_like_wallet_opening_grant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.super_like_transactions(profile_id, amount, kind)
  values (new.profile_id, new.balance, 'welcome');
  return new;
end;
$function$;
revoke all on function private.record_super_like_wallet_opening_grant() from public, anon, authenticated;
drop trigger if exists record_super_like_wallet_opening_grant on public.super_like_wallets;
create trigger record_super_like_wallet_opening_grant
after insert on public.super_like_wallets
for each row execute function private.record_super_like_wallet_opening_grant();

-- Purchase orders are a provider-neutral foundation; no payment provider is
-- enabled until pricing, provider and webhook verification are explicitly added.
create table if not exists public.super_like_purchase_orders (
  id uuid primary key default gen_random_uuid(),
  profile_id bigint not null references public.people(id) on delete cascade,
  package_code text not null,
  credits integer not null check (credits > 0 and credits <= 1000),
  amount_minor integer not null check (amount_minor > 0),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  status text not null default 'pending' check (status in ('pending','paid','failed','cancelled','refunded')),
  payment_provider text,
  provider_reference text,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create unique index if not exists super_like_purchase_provider_reference_uidx
  on public.super_like_purchase_orders(payment_provider, provider_reference)
  where provider_reference is not null;
create index if not exists super_like_purchase_profile_recent_idx
  on public.super_like_purchase_orders(profile_id, created_at desc);
alter table public.super_like_purchase_orders enable row level security;
revoke all on public.super_like_purchase_orders from public, anon, authenticated;
, '', 'g');
  if char_length(v_body) < 1 or char_length(v_body) > 4000 or translate(v_body, E'\t\n\r', '') ~ '[[:cntrl:]]' then
    raise exception 'Invalid message body' using errcode = '22023';
  end if;
  select id into v_sender from public.people where user_id = auth.uid();
  if v_sender is null or p_target_profile_id is null or v_sender = p_target_profile_id then
    raise exception 'Invalid target profile' using errcode = '22023';
  end if;
  if not private.profile_is_discoverable_impl(p_target_profile_id)
     or exists (select 1 from public.blocks b where
       (b.blocker_id = v_sender and b.blocked_id = p_target_profile_id)
       or (b.blocker_id = p_target_profile_id and b.blocked_id = v_sender)) then
    raise exception 'Profile unavailable' using errcode = '42501';
  end if;
  if exists (select 1 from public.conversations c where
    c.status = 'active' and c.participant_one_id = least(v_sender,p_target_profile_id)
    and c.participant_two_id = greatest(v_sender,p_target_profile_id)
    and private.can_access_conversation_impl(c.id)) then
    raise exception 'Already connected. Open the existing conversation.' using errcode = '23505';
  end if;
  if (select count(*) from public.message_requests r where r.sender_profile_id = v_sender
      and r.created_at > clock_timestamp() - interval '24 hours') >= 20 then
    raise exception 'Message request daily limit reached' using errcode = 'P0001';
  end if;
  insert into public.message_requests(sender_profile_id, recipient_profile_id, initial_message)
  values (v_sender, p_target_profile_id, v_body)
  on conflict (sender_profile_id, recipient_profile_id) where status = 'pending'
  do update set initial_message = excluded.initial_message, created_at = clock_timestamp()
  returning id into v_request_id;
  return v_request_id;
end;
$function$;
revoke all on function private.create_message_request_impl(bigint,text) from public, anon, authenticated;

create or replace function public.create_message_request(p_target_profile_id bigint, p_body text)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.create_message_request_impl(p_target_profile_id, p_body);
$function$;
revoke all on function public.create_message_request(bigint,text) from public, anon;
grant execute on function public.create_message_request(bigint,text) to authenticated;

create or replace function private.list_my_message_requests_impl()
returns table(request_id uuid, other_profile_id bigint, other_public_data jsonb, initial_message text, created_at timestamptz, direction text)
language sql
stable
security definer
set search_path = ''
as $function$
  select r.id, other.id,
    jsonb_strip_nulls(jsonb_build_object(
      'Name', case when other.visibility ->> 'basics.display_name' = 'public' then other.data -> 'Name' end,
      'Age', case when other.visibility ->> 'basics.age' = 'public' then other.data -> 'Age' end
    )),
    r.initial_message, r.created_at,
    case when r.recipient_profile_id = viewer.id then 'incoming' else 'outgoing' end
  from public.people viewer
  join public.message_requests r on viewer.id = r.recipient_profile_id or viewer.id = r.sender_profile_id
  join public.people other on other.id = case when viewer.id = r.recipient_profile_id then r.sender_profile_id else r.recipient_profile_id end
  where viewer.user_id = auth.uid() and r.status = 'pending'
    and private.session_is_active_impl() and public.account_can_write()
    and not exists (select 1 from public.blocks b where
      (b.blocker_id = viewer.id and b.blocked_id = other.id)
      or (b.blocker_id = other.id and b.blocked_id = viewer.id))
  order by r.created_at desc;
$function$;
revoke all on function private.list_my_message_requests_impl() from public, anon, authenticated;

create or replace function public.list_my_message_requests()
returns table(request_id uuid, other_profile_id bigint, other_public_data jsonb, initial_message text, created_at timestamptz, direction text)
language sql
stable
security invoker
set search_path = ''
as $function$
  select * from private.list_my_message_requests_impl();
$function$;
revoke all on function public.list_my_message_requests() from public, anon;
grant execute on function public.list_my_message_requests() to authenticated;

create or replace function private.respond_to_message_request_impl(p_request_id uuid, p_accept boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare v_viewer bigint; v_request public.message_requests%rowtype; v_one bigint; v_two bigint; v_conversation uuid;
begin
  if auth.uid() is null or not public.account_can_write() or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  select id into v_viewer from public.people where user_id = auth.uid();
  select * into v_request from public.message_requests where id = p_request_id
    and recipient_profile_id = v_viewer and status = 'pending' for update;
  if not found then raise exception 'Request unavailable' using errcode = '42501'; end if;
  if exists (select 1 from public.blocks b where
      (b.blocker_id = v_viewer and b.blocked_id = v_request.sender_profile_id)
      or (b.blocker_id = v_request.sender_profile_id and b.blocked_id = v_viewer)) then
    raise exception 'Request unavailable' using errcode = '42501';
  end if;
  if not p_accept then
    update public.message_requests set status = 'declined', responded_at = clock_timestamp() where id = p_request_id;
    return null;
  end if;
  v_one := least(v_viewer, v_request.sender_profile_id);
  v_two := greatest(v_viewer, v_request.sender_profile_id);
  insert into public.conversations(participant_one_id, participant_two_id)
  values (v_one, v_two)
  on conflict (participant_one_id, participant_two_id) where status = 'active' do nothing;
  select id into v_conversation from public.conversations
  where participant_one_id = v_one and participant_two_id = v_two and status = 'active'
  order by created_at desc limit 1;
  update public.message_requests set status = 'accepted', responded_at = clock_timestamp() where id = p_request_id;
  insert into public.messages(conversation_id, sender_profile_id, body)
  values (v_conversation, v_request.sender_profile_id, v_request.initial_message);
  return v_conversation;
end;
$function$;
revoke all on function private.respond_to_message_request_impl(uuid,boolean) from public, anon, authenticated;

create or replace function public.respond_to_message_request(p_request_id uuid, p_accept boolean)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.respond_to_message_request_impl(p_request_id, p_accept);
$function$;
revoke all on function public.respond_to_message_request(uuid,boolean) from public, anon;
grant execute on function public.respond_to_message_request(uuid,boolean) to authenticated;do $migration$
declare v_definition text;
begin
  select pg_get_functiondef('private.update_my_profile_field(text,jsonb)'::regprocedure)
    into v_definition;
  v_definition := replace(
    v_definition,
    $old$when 'basics.relationship_type' then 'Relationship type'$old$,
    $new$when 'basics.relationship_type' then 'Relationship type'
        when 'basics.sexuality' then 'Sexuality'$new$
  );
  v_definition := replace(
    v_definition,
    $old$when 'basics.relationship_type' then array['monogamous','open-relationship','polygamous']$old$,
    $new$when 'basics.relationship_type' then array['monogamous','open-relationship','polygamous']
            when 'basics.sexuality' then array['heterosexual','homosexual','bisexual','pansexual','asexual','other']$new$
  );
  if position('basics.sexuality' in v_definition) = 0 then
    raise exception 'Could not extend the existing profile field validator for sexuality';
  end if;
  execute v_definition;
end;
$migration$;

-- Bio is stored in the existing people.data JSON document and is private by default.
create or replace function private.update_my_profile_bio_impl(p_bio text, p_is_public boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_bio text := btrim(coalesce(p_bio, ''));
begin
  if v_user_id is null or not public.account_can_write()
     or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  if char_length(v_bio) > 500
     or v_bio ~ '[[:cntrl:]]'
     or p_is_public is null then
    raise exception 'Invalid profile bio' using errcode = '22023';
  end if;

  update public.people
  set data = case when v_bio = '' then coalesce(data, '{}'::jsonb) - 'Bio'
                  else jsonb_set(coalesce(data, '{}'::jsonb), '{Bio}', to_jsonb(v_bio), true) end,
      visibility = case when v_bio = '' then coalesce(visibility, '{}'::jsonb) - 'profile.bio'
                        else coalesce(visibility, '{}'::jsonb) || jsonb_build_object('profile.bio', case when p_is_public then 'public' else 'private' end) end
  where user_id = v_user_id;
  if not found then raise exception 'Profile not found' using errcode = 'P0002'; end if;
end;
$function$;
revoke all on function private.update_my_profile_bio_impl(text, boolean) from public, anon, authenticated;

create or replace function public.update_my_profile_bio(p_bio text, p_is_public boolean)
returns void
language sql
security invoker
set search_path = ''
as $function$
  select private.update_my_profile_bio_impl(p_bio, p_is_public);
$function$;
revoke all on function public.update_my_profile_bio(text, boolean) from public, anon;
grant execute on function public.update_my_profile_bio(text, boolean) to authenticated;

-- Return only the bio explicitly made public, after rechecking the viewer's
-- active session, discoverability, relationship and block state server-side.
create or replace function private.get_visible_profile_bio_impl(p_profile_id bigint)
returns text
language sql
stable
security definer
set search_path = ''
as $function$
  select case when target.visibility ->> 'profile.bio' = 'public'
    then target.data ->> 'Bio' else null end
  from public.people viewer
  join public.people target on target.id = p_profile_id
  join public.account_deletion_state target_state on target_state.user_id = target.user_id and target_state.status = 'active'
  where viewer.user_id = auth.uid()
    and p_profile_id <> viewer.id
    and private.session_is_active_impl()
    and public.account_can_write()
    and (
      private.profile_is_discoverable_impl(target.id)
      or exists (select 1 from public.likes l where
        (l.from_id = viewer.id and l.to_id = target.id)
        or (l.from_id = target.id and l.to_id = viewer.id))
    )
    and not exists (select 1 from public.blocks b where
      (b.blocker_id = viewer.id and b.blocked_id = target.id)
      or (b.blocker_id = target.id and b.blocked_id = viewer.id));
$function$;
revoke all on function private.get_visible_profile_bio_impl(bigint) from public, anon, authenticated;

create or replace function public.get_visible_profile_bio(p_profile_id bigint)
returns text
language sql
stable
security invoker
set search_path = ''
as $function$
  select private.get_visible_profile_bio_impl(p_profile_id);
$function$;
revoke all on function public.get_visible_profile_bio(bigint) from public, anon;
grant execute on function public.get_visible_profile_bio(bigint) to authenticated;

-- Clear both the private precise location and the legacy display city field.
create or replace function private.remove_my_profile_location_impl()
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare v_user_id uuid := auth.uid();
begin
  if v_user_id is null or not public.account_can_write()
     or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  delete from private.profile_locations location
  using public.people person
  where person.user_id = v_user_id and location.profile_id = person.id;
  update public.people
  set data = coalesce(data, '{}'::jsonb) - 'City',
      visibility = coalesce(visibility, '{}'::jsonb) - 'basics.city'
  where user_id = v_user_id;
end;
$function$;
revoke all on function private.remove_my_profile_location_impl() from public, anon, authenticated;

create or replace function public.remove_my_profile_location()
returns void
language sql
security invoker
set search_path = ''
as $function$
  select private.remove_my_profile_location_impl();
$function$;
revoke all on function public.remove_my_profile_location() from public, anon;
grant execute on function public.remove_my_profile_location() to authenticated;

-- Super Likes: wallet and immutable ledger are intentionally server-managed.
create table if not exists public.super_like_wallets (
  profile_id bigint primary key references public.people(id) on delete cascade,
  balance integer not null default 3 check (balance >= 0 and balance <= 100000),
  updated_at timestamptz not null default clock_timestamp()
);
create table if not exists public.super_like_transactions (
  id bigint generated always as identity primary key,
  profile_id bigint not null references public.people(id) on delete cascade,
  amount integer not null,
  kind text not null check (kind in ('welcome','purchase','spend','refund','admin_adjustment')),
  external_reference text,
  created_at timestamptz not null default clock_timestamp(),
  constraint super_like_transaction_amount check (amount <> 0)
);
create unique index if not exists super_like_purchase_reference_uidx
  on public.super_like_transactions(profile_id, external_reference)
  where external_reference is not null;
create table if not exists public.super_likes (
  from_profile_id bigint not null references public.people(id) on delete cascade,
  to_profile_id bigint not null references public.people(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  primary key (from_profile_id, to_profile_id),
  constraint super_likes_not_self check (from_profile_id <> to_profile_id)
);
create index if not exists super_likes_target_recent_idx
  on public.super_likes(to_profile_id, created_at desc);
alter table public.super_like_wallets enable row level security;
alter table public.super_like_transactions enable row level security;
alter table public.super_likes enable row level security;
revoke all on public.super_like_wallets, public.super_like_transactions, public.super_likes from public, anon, authenticated;

create or replace function private.send_super_like_impl(p_target_profile_id bigint)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare v_sender bigint; v_balance integer;
begin
  if auth.uid() is null or not public.account_can_write() or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  if p_target_profile_id is null or p_target_profile_id < 1 then
    raise exception 'Invalid profile' using errcode = '22023';
  end if;
  select id into v_sender from public.people where user_id = auth.uid() for update;
  if v_sender is null or v_sender = p_target_profile_id then
    raise exception 'Invalid target profile' using errcode = '22023';
  end if;
  if not private.profile_is_discoverable_impl(p_target_profile_id)
     or exists (select 1 from public.blocks b where
       (b.blocker_id = v_sender and b.blocked_id = p_target_profile_id)
       or (b.blocker_id = p_target_profile_id and b.blocked_id = v_sender)) then
    raise exception 'Profile unavailable' using errcode = '42501';
  end if;
  insert into public.super_like_wallets(profile_id) values (v_sender)
    on conflict (profile_id) do nothing;
  select balance into v_balance from public.super_like_wallets where profile_id = v_sender for update;
  if v_balance < 1 then raise exception 'No Super Likes available' using errcode = 'P0001'; end if;
  if exists (select 1 from public.super_likes where from_profile_id = v_sender and to_profile_id = p_target_profile_id) then
    raise exception 'Super Like already sent' using errcode = '23505';
  end if;
  update public.super_like_wallets set balance = balance - 1, updated_at = clock_timestamp() where profile_id = v_sender;
  insert into public.super_like_transactions(profile_id, amount, kind) values (v_sender, -1, 'spend');
  insert into public.super_likes(from_profile_id, to_profile_id) values (v_sender, p_target_profile_id);
  insert into public.likes(from_id, to_id) values (v_sender, p_target_profile_id)
    on conflict (from_id, to_id) do nothing;
  return v_balance - 1;
end;
$function$;
revoke all on function private.send_super_like_impl(bigint) from public, anon, authenticated;

create or replace function public.send_super_like(p_target_profile_id bigint)
returns integer
language sql
security invoker
set search_path = ''
as $function$
  select private.send_super_like_impl(p_target_profile_id);
$function$;
revoke all on function public.send_super_like(bigint) from public, anon;
grant execute on function public.send_super_like(bigint) to authenticated;

create or replace function private.list_my_super_likes_impl()
returns table(profile_id bigint, public_data jsonb, created_at timestamptz, remaining integer)
language sql
stable
security definer
set search_path = ''
as $function$
  select target.id,
    jsonb_strip_nulls(jsonb_build_object(
      'Name', case when target.visibility ->> 'basics.display_name' = 'public' then target.data -> 'Name' end,
      'Age', case when target.visibility ->> 'basics.age' = 'public' then target.data -> 'Age' end
    )),
    sent.created_at,
    coalesce(wallet.balance, 3)
  from public.people viewer
  join public.super_likes sent on sent.from_profile_id = viewer.id
  join public.people target on target.id = sent.to_profile_id
  left join public.super_like_wallets wallet on wallet.profile_id = viewer.id
  where viewer.user_id = auth.uid()
    and private.session_is_active_impl()
    and public.account_can_write()
    and not exists (select 1 from public.blocks b where
      (b.blocker_id = viewer.id and b.blocked_id = target.id)
      or (b.blocker_id = target.id and b.blocked_id = viewer.id))
  order by sent.created_at desc;
$function$;
revoke all on function private.list_my_super_likes_impl() from public, anon, authenticated;

create or replace function public.list_my_super_likes()
returns table(profile_id bigint, public_data jsonb, created_at timestamptz, remaining integer)
language sql
stable
security invoker
set search_path = ''
as $function$
  select * from private.list_my_super_likes_impl();
$function$;
revoke all on function public.list_my_super_likes() from public, anon;
grant execute on function public.list_my_super_likes() to authenticated;

-- Message requests provide a controlled first-contact path without opening chat
-- until the recipient explicitly accepts. No direct table access is granted.
create table if not exists public.message_requests (
  id uuid primary key default gen_random_uuid(),
  sender_profile_id bigint not null references public.people(id) on delete cascade,
  recipient_profile_id bigint not null references public.people(id) on delete cascade,
  initial_message text not null,
  status text not null default 'pending' check (status in ('pending','accepted','declined','cancelled')),
  created_at timestamptz not null default clock_timestamp(),
  responded_at timestamptz,
  constraint message_requests_distinct_profiles check (sender_profile_id <> recipient_profile_id),
  constraint message_requests_body_length check (char_length(initial_message) between 1 and 4000)
);
create unique index if not exists message_requests_one_pending_pair_uidx
  on public.message_requests(sender_profile_id, recipient_profile_id) where status = 'pending';
create index if not exists message_requests_recipient_recent_idx
  on public.message_requests(recipient_profile_id, created_at desc) where status = 'pending';
alter table public.message_requests enable row level security;
revoke all on public.message_requests from public, anon, authenticated;

-- Accepted requests are an alternate authorization basis for a chat, alongside mutual likes.
do $migration$
declare v_definition text;
begin
  select pg_get_functiondef('private.can_access_conversation_impl(uuid)'::regprocedure) into v_definition;
  v_definition := replace(
    v_definition,
    'and exists (select 1 from public.likes l where l.from_id = c.participant_one_id and l.to_id = c.participant_two_id)
        and exists (select 1 from public.likes l where l.from_id = c.participant_two_id and l.to_id = c.participant_one_id)',
    'and (
          (exists (select 1 from public.likes l where l.from_id = c.participant_one_id and l.to_id = c.participant_two_id)
           and exists (select 1 from public.likes l where l.from_id = c.participant_two_id and l.to_id = c.participant_one_id))
          or exists (select 1 from public.message_requests r where r.status = ''accepted''
            and ((r.sender_profile_id = c.participant_one_id and r.recipient_profile_id = c.participant_two_id)
              or (r.sender_profile_id = c.participant_two_id and r.recipient_profile_id = c.participant_one_id)))
        )'
  );
  execute v_definition;
end;
$migration$;

create or replace function private.create_message_request_impl(p_target_profile_id bigint, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare v_sender bigint; v_body text := btrim(coalesce(p_body, '')); v_request_id uuid;
begin
  if auth.uid() is null or not public.account_can_write() or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 4000 or v_body ~ '[[:cntrl:]]' then
    raise exception 'Invalid message body' using errcode = '22023';
  end if;
  select id into v_sender from public.people where user_id = auth.uid();
  if v_sender is null or p_target_profile_id is null or v_sender = p_target_profile_id then
    raise exception 'Invalid target profile' using errcode = '22023';
  end if;
  if not private.profile_is_discoverable_impl(p_target_profile_id)
     or exists (select 1 from public.blocks b where
       (b.blocker_id = v_sender and b.blocked_id = p_target_profile_id)
       or (b.blocker_id = p_target_profile_id and b.blocked_id = v_sender)) then
    raise exception 'Profile unavailable' using errcode = '42501';
  end if;
  if exists (select 1 from public.conversations c where
    c.status = 'active' and c.participant_one_id = least(v_sender,p_target_profile_id)
    and c.participant_two_id = greatest(v_sender,p_target_profile_id)
    and private.can_access_conversation_impl(c.id)) then
    raise exception 'Already connected. Open the existing conversation.' using errcode = '23505';
  end if;
  if (select count(*) from public.message_requests r where r.sender_profile_id = v_sender
      and r.created_at > clock_timestamp() - interval '24 hours') >= 20 then
    raise exception 'Message request daily limit reached' using errcode = 'P0001';
  end if;
  insert into public.message_requests(sender_profile_id, recipient_profile_id, initial_message)
  values (v_sender, p_target_profile_id, v_body)
  on conflict (sender_profile_id, recipient_profile_id) where status = 'pending'
  do update set initial_message = excluded.initial_message, created_at = clock_timestamp()
  returning id into v_request_id;
  return v_request_id;
end;
$function$;
revoke all on function private.create_message_request_impl(bigint,text) from public, anon, authenticated;

create or replace function public.create_message_request(p_target_profile_id bigint, p_body text)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.create_message_request_impl(p_target_profile_id, p_body);
$function$;
revoke all on function public.create_message_request(bigint,text) from public, anon;
grant execute on function public.create_message_request(bigint,text) to authenticated;

create or replace function private.list_my_message_requests_impl()
returns table(request_id uuid, other_profile_id bigint, other_public_data jsonb, initial_message text, created_at timestamptz, direction text)
language sql
stable
security definer
set search_path = ''
as $function$
  select r.id, other.id,
    jsonb_strip_nulls(jsonb_build_object(
      'Name', case when other.visibility ->> 'basics.display_name' = 'public' then other.data -> 'Name' end,
      'Age', case when other.visibility ->> 'basics.age' = 'public' then other.data -> 'Age' end
    )),
    r.initial_message, r.created_at,
    case when r.recipient_profile_id = viewer.id then 'incoming' else 'outgoing' end
  from public.people viewer
  join public.message_requests r on viewer.id = r.recipient_profile_id or viewer.id = r.sender_profile_id
  join public.people other on other.id = case when viewer.id = r.recipient_profile_id then r.sender_profile_id else r.recipient_profile_id end
  where viewer.user_id = auth.uid() and r.status = 'pending'
    and private.session_is_active_impl() and public.account_can_write()
    and not exists (select 1 from public.blocks b where
      (b.blocker_id = viewer.id and b.blocked_id = other.id)
      or (b.blocker_id = other.id and b.blocked_id = viewer.id))
  order by r.created_at desc;
$function$;
revoke all on function private.list_my_message_requests_impl() from public, anon, authenticated;

create or replace function public.list_my_message_requests()
returns table(request_id uuid, other_profile_id bigint, other_public_data jsonb, initial_message text, created_at timestamptz, direction text)
language sql
stable
security invoker
set search_path = ''
as $function$
  select * from private.list_my_message_requests_impl();
$function$;
revoke all on function public.list_my_message_requests() from public, anon;
grant execute on function public.list_my_message_requests() to authenticated;

create or replace function private.respond_to_message_request_impl(p_request_id uuid, p_accept boolean)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare v_viewer bigint; v_request public.message_requests%rowtype; v_one bigint; v_two bigint; v_conversation uuid;
begin
  if auth.uid() is null or not public.account_can_write() or not private.session_is_active_impl() then
    raise exception 'Active authenticated account required' using errcode = '42501';
  end if;
  select id into v_viewer from public.people where user_id = auth.uid();
  select * into v_request from public.message_requests where id = p_request_id
    and recipient_profile_id = v_viewer and status = 'pending' for update;
  if not found then raise exception 'Request unavailable' using errcode = '42501'; end if;
  if exists (select 1 from public.blocks b where
      (b.blocker_id = v_viewer and b.blocked_id = v_request.sender_profile_id)
      or (b.blocker_id = v_request.sender_profile_id and b.blocked_id = v_viewer)) then
    raise exception 'Request unavailable' using errcode = '42501';
  end if;
  if not p_accept then
    update public.message_requests set status = 'declined', responded_at = clock_timestamp() where id = p_request_id;
    return null;
  end if;
  v_one := least(v_viewer, v_request.sender_profile_id);
  v_two := greatest(v_viewer, v_request.sender_profile_id);
  insert into public.conversations(participant_one_id, participant_two_id)
  values (v_one, v_two)
  on conflict (participant_one_id, participant_two_id) where status = 'active' do nothing;
  select id into v_conversation from public.conversations
  where participant_one_id = v_one and participant_two_id = v_two and status = 'active'
  order by created_at desc limit 1;
  update public.message_requests set status = 'accepted', responded_at = clock_timestamp() where id = p_request_id;
  insert into public.messages(conversation_id, sender_profile_id, body)
  values (v_conversation, v_request.sender_profile_id, v_request.initial_message);
  return v_conversation;
end;
$function$;
revoke all on function private.respond_to_message_request_impl(uuid,boolean) from public, anon, authenticated;

create or replace function public.respond_to_message_request(p_request_id uuid, p_accept boolean)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.respond_to_message_request_impl(p_request_id, p_accept);
$function$;
revoke all on function public.respond_to_message_request(uuid,boolean) from public, anon;
grant execute on function public.respond_to_message_request(uuid,boolean) to authenticated;


create or replace function private.get_my_super_like_balance_impl()
returns integer
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(
    (select wallet.balance
     from public.super_like_wallets wallet
     join public.people person on person.id = wallet.profile_id
     where person.user_id = auth.uid()),
    3
  )
  where auth.uid() is not null
    and private.session_is_active_impl()
    and public.account_can_write();
$function$;
revoke all on function private.get_my_super_like_balance_impl() from public, anon, authenticated;

create or replace function public.get_my_super_like_balance()
returns integer
language sql
stable
security invoker
set search_path = ''
as $function$
  select private.get_my_super_like_balance_impl();
$function$;
revoke all on function public.get_my_super_like_balance() from public, anon;
grant execute on function public.get_my_super_like_balance() to authenticated;


-- Email verification is mirrored into a minimal profile flag. The only writer
-- checks auth.users for the caller's own confirmed address; clients cannot set it.
alter table public.people
  add column if not exists is_verified boolean not null default false;

create or replace function private.sync_my_profile_email_verification_impl()
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_is_verified boolean;
begin
  if v_user_id is null or not private.session_is_active_impl() then
    raise exception 'Active authenticated session required' using errcode = '42501';
  end if;
  select email_confirmed_at is not null
    into v_is_verified
    from auth.users
    where id = v_user_id;
  if not found then
    raise exception 'Authenticated user not found' using errcode = 'P0002';
  end if;
  update public.people
    set is_verified = coalesce(v_is_verified, false)
    where user_id = v_user_id;
  return coalesce(v_is_verified, false);
end;
$function$;
revoke all on function private.sync_my_profile_email_verification_impl() from public, anon, authenticated;

create or replace function public.sync_my_profile_email_verification()
returns boolean
language sql
security invoker
set search_path = ''
as $function$
  select private.sync_my_profile_email_verification_impl();
$function$;
revoke all on function public.sync_my_profile_email_verification() from public, anon;
grant execute on function public.sync_my_profile_email_verification() to authenticated;

create or replace function private.get_public_profile_verification_impl(p_profile_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select target.is_verified
  from public.people viewer
  join public.people target on target.id = p_profile_id
  where viewer.user_id = auth.uid()
    and p_profile_id <> viewer.id
    and private.session_is_active_impl()
    and public.account_can_write()
    and (
      private.profile_is_discoverable_impl(target.id)
      or exists (select 1 from public.likes l where
        (l.from_id = viewer.id and l.to_id = target.id)
        or (l.from_id = target.id and l.to_id = viewer.id))
    )
    and not exists (select 1 from public.blocks b where
      (b.blocker_id = viewer.id and b.blocked_id = target.id)
      or (b.blocker_id = target.id and b.blocked_id = viewer.id));
$function$;
revoke all on function private.get_public_profile_verification_impl(bigint) from public, anon, authenticated;

create or replace function public.get_public_profile_verification(p_profile_id bigint)
returns boolean
language sql
stable
security invoker
set search_path = ''
as $function$
  select private.get_public_profile_verification_impl(p_profile_id);
$function$;
revoke all on function public.get_public_profile_verification(bigint) from public, anon;
grant execute on function public.get_public_profile_verification(bigint) to authenticated;

-- Public wrappers are invoker functions, so authenticated callers need EXECUTE
-- on the private SECURITY DEFINER implementation they delegate to.
grant usage on schema private to authenticated;
grant execute on function private.update_my_profile_bio_impl(text, boolean) to authenticated;
grant execute on function private.get_visible_profile_bio_impl(bigint) to authenticated;
grant execute on function private.remove_my_profile_location_impl() to authenticated;
grant execute on function private.send_super_like_impl(bigint) to authenticated;
grant execute on function private.list_my_super_likes_impl() to authenticated;
grant execute on function private.get_my_super_like_balance_impl() to authenticated;
grant execute on function private.create_message_request_impl(bigint, text) to authenticated;
grant execute on function private.list_my_message_requests_impl() to authenticated;
grant execute on function private.respond_to_message_request_impl(uuid, boolean) to authenticated;
grant execute on function private.sync_my_profile_email_verification_impl() to authenticated;
grant execute on function private.get_public_profile_verification_impl(bigint) to authenticated;

grant execute on function private.set_my_profile_sexuality_impl(text, boolean, text) to authenticated;


-- A wallet-opening grant is recorded in the same immutable ledger as later purchases.
create or replace function private.record_super_like_wallet_opening_grant()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.super_like_transactions(profile_id, amount, kind)
  values (new.profile_id, new.balance, 'welcome');
  return new;
end;
$function$;
revoke all on function private.record_super_like_wallet_opening_grant() from public, anon, authenticated;
drop trigger if exists record_super_like_wallet_opening_grant on public.super_like_wallets;
create trigger record_super_like_wallet_opening_grant
after insert on public.super_like_wallets
for each row execute function private.record_super_like_wallet_opening_grant();

-- Purchase orders are a provider-neutral foundation; no payment provider is
-- enabled until pricing, provider and webhook verification are explicitly added.
create table if not exists public.super_like_purchase_orders (
  id uuid primary key default gen_random_uuid(),
  profile_id bigint not null references public.people(id) on delete cascade,
  package_code text not null,
  credits integer not null check (credits > 0 and credits <= 1000),
  amount_minor integer not null check (amount_minor > 0),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  status text not null default 'pending' check (status in ('pending','paid','failed','cancelled','refunded')),
  payment_provider text,
  provider_reference text,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create unique index if not exists super_like_purchase_provider_reference_uidx
  on public.super_like_purchase_orders(payment_provider, provider_reference)
  where provider_reference is not null;
create index if not exists super_like_purchase_profile_recent_idx
  on public.super_like_purchase_orders(profile_id, created_at desc);
alter table public.super_like_purchase_orders enable row level security;
revoke all on public.super_like_purchase_orders from public, anon, authenticated;

grant execute on function private.get_profile_for_message_request_impl(bigint) to authenticated;
