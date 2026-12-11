-- Call / WhatsApp leads: one row each time a visitor confirms "Call now" or "WhatsApp now" for a photographer.
-- Additive only: a new table, no change to existing tables or rows.
-- service_id / package_id / level are null for contacts from the profile header or a listing card (no package).
-- level and service_id are copied at insert time, so a lead still counts for its service and level after the package
-- is deleted (package_id then becomes null).
-- dedup_key = sha256(photographer | package | channel | visitor | IST day), computed by the app: one lead per visitor,
-- package and channel per day. It is a hash, so no visitor identifier is stored.
-- Written only by the app's server connection (route /api/contact-lead); admins read through RLS.
CREATE TABLE IF NOT EXISTS public.contact_leads (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    photographer_id uuid NOT NULL REFERENCES public.photographers(id) ON DELETE CASCADE,
    service_id uuid REFERENCES public.services(id) ON DELETE SET NULL,
    package_id uuid REFERENCES public.packages(id) ON DELETE SET NULL,
    level public.package_level,
    channel varchar(10) NOT NULL CHECK (channel IN ('whatsapp', 'call')),
    dedup_key char(64) NOT NULL UNIQUE,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contact_leads_photographer_created_idx ON public.contact_leads (photographer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS contact_leads_created_idx ON public.contact_leads (created_at DESC);
CREATE INDEX IF NOT EXISTS contact_leads_package_idx ON public.contact_leads (package_id) WHERE package_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS contact_leads_service_idx ON public.contact_leads (service_id) WHERE service_id IS NOT NULL;

ALTER TABLE public.contact_leads ENABLE ROW LEVEL SECURITY;

CREATE POLICY "contact_leads_admin_read" ON public.contact_leads
    FOR SELECT TO authenticated USING (public.is_admin());

-- Least privilege (see 0030): visitors and photographers get nothing; admins only read (policy above).
REVOKE ALL ON public.contact_leads FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.contact_leads TO authenticated;
