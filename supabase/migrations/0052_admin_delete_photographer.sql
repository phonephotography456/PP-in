-- Admin permanently deletes a photographer account: the profile with everything under it, and the login.
-- Additive: one function. There is no service-role key on the app server, so the auth user is removed here, the same way
-- admin_create_photographer (0048) creates it. Only an admin can run it (is_admin() reads the caller's JWT).
--
-- Deleting the photographers row fires cascade_photographer_deletion (0042: portfolio, packages and their images,
-- services, phones, reviews, featured items); contact_leads go by ON DELETE CASCADE. Deleting auth.users removes its
-- identities, sessions and tokens (ON DELETE CASCADE in the auth schema).
--
-- Returns the stored image URLs of the deleted rows, so the app can remove the files from storage after the commit.
-- Refuses an account that is an admin login, so an admin can never be deleted through a photographer profile.
-- Rollback: DROP FUNCTION public.admin_delete_photographer(uuid);

CREATE OR REPLACE FUNCTION public.admin_delete_photographer(p_id uuid)
RETURNS SETOF text AS $$
DECLARE
    v_user uuid;
    v_urls text[];
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
    END IF;

    SELECT user_id INTO v_user FROM public.photographers WHERE id = p_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Photographer not found.' USING ERRCODE = 'P0001';
    END IF;
    IF v_user = auth.uid() OR EXISTS (
        SELECT 1 FROM auth.users WHERE id = v_user AND raw_app_meta_data ->> 'role' IS DISTINCT FROM 'photographer'
    ) THEN
        RAISE EXCEPTION 'This login is not a photographer account and cannot be deleted here.' USING ERRCODE = 'P0001';
    END IF;

    SELECT array_agg(u) INTO v_urls FROM (
        SELECT unnest(ARRAY[profile_photo_url, logo_url, banner_url]) AS u FROM public.photographers WHERE id = p_id
        UNION ALL
        SELECT pi.image_url FROM public.package_images pi
            JOIN public.packages k ON k.id = pi.package_id WHERE k.photographer_id = p_id
        UNION ALL
        SELECT po.image_url FROM public.portfolio_images po
            JOIN public.portfolio_segments s ON s.id = po.segment_id WHERE s.photographer_id = p_id
    ) x WHERE u IS NOT NULL;

    DELETE FROM public.photographers WHERE id = p_id;
    DELETE FROM auth.users WHERE id = v_user;

    RETURN QUERY SELECT unnest(coalesce(v_urls, ARRAY[]::text[]));
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';

REVOKE ALL ON FUNCTION public.admin_delete_photographer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_delete_photographer(uuid) TO authenticated;
