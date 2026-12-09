-- Messages sent from the public Contact Us form. Anyone may insert one (validated, rate limited in the app);
-- only admins can read, mark as read or delete them.
CREATE TABLE IF NOT EXISTS public.contact_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name varchar(120) NOT NULL CHECK (char_length(btrim(name)) > 0),
    email varchar(254) NOT NULL CHECK (char_length(btrim(email)) > 0),
    phone varchar(20),
    subject varchar(150) NOT NULL CHECK (char_length(btrim(subject)) > 0),
    message text NOT NULL CHECK (char_length(btrim(message)) BETWEEN 1 AND 3000),
    is_read boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contact_messages_created_idx ON public.contact_messages (created_at DESC);

ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "contact_messages_public_insert" ON public.contact_messages
    FOR INSERT TO anon, authenticated WITH CHECK (is_read = false);
CREATE POLICY "contact_messages_admin_all" ON public.contact_messages
    FOR ALL TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

-- Least privilege (see 0030): visitors can only insert; the admin policy gates everything else for authenticated.
REVOKE ALL ON public.contact_messages FROM PUBLIC, anon, authenticated;
GRANT INSERT ON public.contact_messages TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.contact_messages TO authenticated;
