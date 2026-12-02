-- Prevent concurrent uploads from assigning the same gallery slot.
-- DEFERRABLE allows the primary-photo RPC to swap two positions in one UPDATE.
alter table public.profile_photos
  add constraint profile_photos_profile_position_key
  unique (profile_id, "position")
  deferrable initially immediate;
