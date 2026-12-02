alter table public.likes
  add constraint likes_no_self_like
  check (from_id <> to_id);

alter table public.blocks
  add constraint blocks_no_self_block
  check (blocker_id <> blocked_id);
