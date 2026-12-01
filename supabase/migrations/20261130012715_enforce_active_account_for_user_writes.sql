-- PEOPLE
ALTER POLICY "update own profile"
ON public.people
USING (
    user_id = auth.uid()
    AND account_can_write()
)
WITH CHECK (
    user_id = auth.uid()
    AND account_can_write()
);

ALTER POLICY "delete own profile"
ON public.people
USING (
    user_id = auth.uid()
    AND account_can_write()
);

-- PROFILE PHOTOS
ALTER POLICY "update own profile photos"
ON public.profile_photos
USING (
    EXISTS (
        SELECT 1
        FROM public.people p
        WHERE p.id = profile_photos.profile_id
          AND p.user_id = auth.uid()
          AND split_part(profile_photos.path, '/', 1) = auth.uid()::text
    )
    AND account_can_write()
)
WITH CHECK (
    EXISTS (
        SELECT 1
        FROM public.people p
        WHERE p.id = profile_photos.profile_id
          AND p.user_id = auth.uid()
          AND split_part(profile_photos.path, '/', 1) = auth.uid()::text
    )
    AND account_can_write()
);

ALTER POLICY "delete own profile photos"
ON public.profile_photos
USING (
    EXISTS (
        SELECT 1
        FROM public.people p
        WHERE p.id = profile_photos.profile_id
          AND p.user_id = auth.uid()
    )
    AND account_can_write()
);

-- BLOCKS
ALTER POLICY "insert own blocks"
ON public.blocks
WITH CHECK (
    blocker_id IN (
        SELECT people.id
        FROM public.people
        WHERE people.user_id = auth.uid()
    )
    AND account_can_write()
);

ALTER POLICY "delete own blocks"
ON public.blocks
USING (
    blocker_id IN (
        SELECT people.id
        FROM public.people
        WHERE people.user_id = auth.uid()
    )
    AND account_can_write()
);

-- LIKES
ALTER POLICY "insert own likes"
ON public.likes
WITH CHECK (
    from_id IN (
        SELECT people.id
        FROM public.people
        WHERE people.user_id = auth.uid()
    )
    AND account_can_write()
);

ALTER POLICY "delete own likes"
ON public.likes
USING (
    from_id IN (
        SELECT people.id
        FROM public.people
        WHERE people.user_id = auth.uid()
    )
    AND account_can_write()
);

-- STORAGE
ALTER POLICY "delete own photos"
ON storage.objects
USING (
    bucket_id = 'photos'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND account_can_write()
);;
