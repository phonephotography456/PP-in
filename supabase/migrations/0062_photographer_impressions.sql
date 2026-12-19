-- Photographer impressions for the admin Analytics page: one row each time a photographer's card is seen in a listing
-- ('listing') or their profile page is opened ('profile'). Calls and WhatsApp messages already live in contact_leads (0051).
-- Additive only: a new table, no change to existing tables or rows. History starts at deploy; nothing is backfilled.
-- dedup_key = sha256(photographer | kind | visitor | IST day), computed by the app: one impression per visitor, photographer
-- and kind per day. It is a hash, so no visitor identifier is stored.
-- Written only by the app's server connection (route /api/impression); admins read through RLS.
CREATE TABLE IF NOT EXISTS public.photographer_impressions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    photographer_id uuid NOT NULL REFERENCES public.photographers(id) ON DELETE CASCADE,
    kind varchar(10) NOT NULL CHECK (kind IN ('listing', 'profile')),
    dedup_key char(64) NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS photographer_impressions_photographer_created_idx ON public.photographer_impressions (photographer_id, created_at DESC);

ALTER TABLE public.photographer_impressions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "photographer_impressions_admin_read" ON public.photographer_impressions
    FOR SELECT TO authenticated USING (public.is_admin());

-- Least privilege (see 0030): visitors and photographers get nothing; admins only read (policy above).
REVOKE ALL ON public.photographer_impressions FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.photographer_impressions TO authenticated;
