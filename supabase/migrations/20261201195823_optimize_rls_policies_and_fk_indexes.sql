-- Optimize per-row auth function evaluation in RLS policies.
-- Preserve the existing ownership and account-state predicates exactly.

DROP POLICY "delete own blocks" ON public.blocks;
CREATE POLICY "delete own blocks" ON public.blocks
FOR DELETE TO authenticated
USING (
  blocker_id IN (SELECT p.id FROM public.people p WHERE p.user_id = (SELECT auth.uid()))
  AND account_can_write()
);

DROP POLICY "insert own blocks" ON public.blocks;
CREATE POLICY "insert own blocks" ON public.blocks
FOR INSERT TO authenticated
WITH CHECK (
  blocker_id IN (SELECT p.id FROM public.people p WHERE p.user_id = (SELECT auth.uid()))
  AND account_can_write()
);

DROP POLICY "read own blocks" ON public.blocks;
CREATE POLICY "read own blocks" ON public.blocks
FOR SELECT TO authenticated
USING (
  blocker_id IN (SELECT p.id FROM public.people p WHERE p.user_id = (SELECT auth.uid()))
);

DROP POLICY "delete own likes" ON public.likes;
CREATE POLICY "delete own likes" ON public.likes
FOR DELETE TO authenticated
USING (
  from_id IN (SELECT p.id FROM public.people p WHERE p.user_id = (SELECT auth.uid()))
  AND account_can_write()
);

DROP POLICY "insert own likes" ON public.likes;
CREATE POLICY "insert own likes" ON public.likes
FOR INSERT TO authenticated
WITH CHECK (
  from_id IN (SELECT p.id FROM public.people p WHERE p.user_id = (SELECT auth.uid()))
  AND account_can_write()
);

DROP POLICY "read own likes" ON public.likes;
CREATE POLICY "read own likes" ON public.likes
FOR SELECT TO authenticated
USING (
  from_id IN (SELECT p.id FROM public.people p WHERE p.user_id = (SELECT auth.uid()))
  OR to_id IN (SELECT p.id FROM public.people p WHERE p.user_id = (SELECT auth.uid()))
);

DROP POLICY "delete own profile" ON public.people;
CREATE POLICY "delete own profile" ON public.people
FOR DELETE TO authenticated
USING (user_id = (SELECT auth.uid()) AND account_can_write());

DROP POLICY "insert own profile" ON public.people;
CREATE POLICY "insert own profile" ON public.people
FOR INSERT TO authenticated
WITH CHECK (user_id = (SELECT auth.uid()) AND account_can_write());

DROP POLICY "read own profile" ON public.people;
CREATE POLICY "read own profile" ON public.people
FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()));

DROP POLICY "update own profile" ON public.people;
CREATE POLICY "update own profile" ON public.people
FOR UPDATE TO authenticated
USING (user_id = (SELECT auth.uid()) AND account_can_write())
WITH CHECK (user_id = (SELECT auth.uid()) AND account_can_write());

DROP POLICY "delete own profile photos" ON public.profile_photos;
CREATE POLICY "delete own profile photos" ON public.profile_photos
FOR DELETE TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.people p
    WHERE p.id = profile_photos.profile_id
      AND p.user_id = (SELECT auth.uid())
  )
  AND account_can_write()
);

DROP POLICY "insert own profile photos" ON public.profile_photos;
CREATE POLICY "insert own profile photos" ON public.profile_photos
FOR INSERT TO authenticated
WITH CHECK (
  is_public = false
  AND EXISTS (
    SELECT 1 FROM public.people p
    WHERE p.id = profile_photos.profile_id
      AND p.user_id = (SELECT auth.uid())
      AND split_part(profile_photos.path, '/', 1) = (SELECT auth.uid())::text
  )
  AND account_can_write()
  AND has_active_photo_consent()
);

DROP POLICY "read own profile photos" ON public.profile_photos;
CREATE POLICY "read own profile photos" ON public.profile_photos
FOR SELECT TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.people p
    WHERE p.id = profile_photos.profile_id
      AND p.user_id = (SELECT auth.uid())
  )
);

DROP POLICY "update own profile photos" ON public.profile_photos;
CREATE POLICY "update own profile photos" ON public.profile_photos
FOR UPDATE TO authenticated
USING (
  EXISTS (
    SELECT 1 FROM public.people p
    WHERE p.id = profile_photos.profile_id
      AND p.user_id = (SELECT auth.uid())
      AND split_part(profile_photos.path, '/', 1) = (SELECT auth.uid())::text
  )
  AND account_can_write()
)
WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.people p
    WHERE p.id = profile_photos.profile_id
      AND p.user_id = (SELECT auth.uid())
      AND split_part(profile_photos.path, '/', 1) = (SELECT auth.uid())::text
  )
  AND account_can_write()
  AND ((NOT is_public) OR has_active_photo_consent())
);

DROP POLICY "insert own reports" ON public.reports;
CREATE POLICY "insert own reports" ON public.reports
FOR INSERT TO authenticated
WITH CHECK (
  reporter_id IN (SELECT p.id FROM public.people p WHERE p.user_id = (SELECT auth.uid()))
);

DROP POLICY "read own reports" ON public.reports
FOR SELECT TO authenticated
USING (
  reporter_id IN (SELECT p.id FROM public.people p WHERE p.user_id = (SELECT auth.uid()))
);

-- Cover foreign-key lookups not covered by existing leading index columns.
CREATE INDEX IF NOT EXISTS blocks_blocked_id_idx ON public.blocks (blocked_id);
CREATE INDEX IF NOT EXISTS likes_to_id_idx ON public.likes (to_id);
CREATE INDEX IF NOT EXISTS report_retention_holds_created_by_idx ON public.report_retention_holds (created_by);
CREATE INDEX IF NOT EXISTS report_retention_holds_released_by_idx ON public.report_retention_holds (released_by);
CREATE INDEX IF NOT EXISTS reports_reported_id_idx ON public.reports (reported_id);
CREATE INDEX IF NOT EXISTS reports_reporter_id_idx ON public.reports (reporter_id);
