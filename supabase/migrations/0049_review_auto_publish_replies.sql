-- Customer reviews publish straight away (no admin approval); an admin can still delete one afterwards (admin_all
-- policy + the DELETE grant from 0008, unchanged). Photographers can read the live reviews of their own profile and
-- reply to each one; the reply shows under the review on the public page and on the customer's "My reviews" page.
--
-- 1. New columns reply_text / replied_at. Public (anon) reads use column grants since 0014, so the new columns are
--    granted explicitly.
-- 2. Insert policy: new reviews must arrive as 'approved' and without a reply.
-- 3. Existing 'pending' reviews become 'approved' (nothing is moderated any more). Rejected ones stay hidden.
-- 4. Photographer reads and replies go through two SECURITY DEFINER functions instead of a new SELECT / UPDATE policy:
--    a policy would also hand photographers the reviewer's auth user id and every other column (0028 hid those from
--    signed-in users), and a reply must never be able to change the rating or text.

-- 1 ------------------------------------------------------------------------------------------------------------
ALTER TABLE public.service_reviews ADD COLUMN IF NOT EXISTS reply_text text;
ALTER TABLE public.service_reviews ADD COLUMN IF NOT EXISTS replied_at timestamptz;
ALTER TABLE public.service_reviews
    ADD CONSTRAINT service_reviews_reply_len CHECK (reply_text IS NULL OR char_length(reply_text) <= 1000);
GRANT SELECT (reply_text, replied_at) ON public.service_reviews TO anon;

-- 2 ------------------------------------------------------------------------------------------------------------
ALTER POLICY "service_reviews_reviewer_insert_own" ON public.service_reviews
    WITH CHECK (
        reviewer_user_id = (SELECT auth.uid())
        AND (SELECT public.is_customer_account())
        AND status = 'approved'
        AND reviewed_by IS NULL
        AND reviewed_at IS NULL
        AND reply_text IS NULL
        AND replied_at IS NULL
        AND package_id IS NOT NULL
        AND public.review_package_is_public(photographer_id, service_id, package_id)
    );

-- 3 ------------------------------------------------------------------------------------------------------------
UPDATE public.service_reviews SET status = 'approved' WHERE status = 'pending';

-- 4 ------------------------------------------------------------------------------------------------------------
-- Live reviews of the calling photographer's own profile, newest first, with the service and package names.
CREATE OR REPLACE FUNCTION public.my_photographer_reviews()
RETURNS TABLE (
    id uuid, service_name text, package_level text, rating integer, title text, review_text text,
    reviewer_name text, submitted_at timestamptz, reply_text text, replied_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
    IF NOT public.is_photographer_account() THEN
        RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
        SELECT r.id, s.name::text, pk.level::text, r.rating, r.title::text, r.review_text,
               r.reviewer_name::text, r.submitted_at, r.reply_text, r.replied_at
        FROM public.service_reviews r
        JOIN public.photographers ph ON ph.id = r.photographer_id
        JOIN public.services s ON s.id = r.service_id
        LEFT JOIN public.packages pk ON pk.id = r.package_id
        WHERE ph.user_id = auth.uid() AND r.status = 'approved'
        ORDER BY r.submitted_at DESC
        LIMIT 500;
END;
$$;
REVOKE ALL ON FUNCTION public.my_photographer_reviews() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_photographer_reviews() TO authenticated, service_role;

-- Sets, edits or (empty text) removes the reply on one live review of the calling photographer's own profile.
-- Only reply_text / replied_at change. Returns the photographer id so the app can refresh that profile's pages.
CREATE OR REPLACE FUNCTION public.reply_to_review(p_review uuid, p_reply text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
    v_photographer uuid;
    v_reply text := NULLIF(btrim(p_reply), '');
BEGIN
    IF NOT public.is_photographer_account() THEN
        RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
    END IF;
    SELECT r.photographer_id INTO v_photographer
    FROM public.service_reviews r
    JOIN public.photographers ph ON ph.id = r.photographer_id
    WHERE r.id = p_review AND r.status = 'approved' AND ph.user_id = auth.uid();
    IF v_photographer IS NULL THEN
        RAISE EXCEPTION 'Review not found' USING ERRCODE = '42501';
    END IF;
    IF public.photographer_content_locked(v_photographer) THEN
        RAISE EXCEPTION 'This account can no longer reply to reviews' USING ERRCODE = '42501';
    END IF;
    UPDATE public.service_reviews
    SET reply_text = v_reply, replied_at = CASE WHEN v_reply IS NULL THEN NULL ELSE NOW() END
    WHERE id = p_review;
    RETURN v_photographer;
END;
$$;
REVOKE ALL ON FUNCTION public.reply_to_review(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reply_to_review(uuid, text) TO authenticated, service_role;
