-- Bulk import check: which of these emails already belong to a login (photographer, customer or any other account)?
-- An email can be used by only one account, so the Excel import must see them before it creates anything.
-- Additive: one read-only function. Admin only (is_admin() reads the caller's JWT); returns nothing but the matching
-- emails, lower-cased. No table or data change.
SET lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.admin_existing_emails(p_emails text[])
RETURNS SETOF text AS $$
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
    END IF;
    RETURN QUERY
        SELECT DISTINCT lower(u.email)::text
        FROM auth.users u
        WHERE lower(u.email) = ANY (SELECT lower(btrim(e)) FROM unnest(p_emails) AS e);
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '';

REVOKE ALL ON FUNCTION public.admin_existing_emails(text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_existing_emails(text[]) TO authenticated;
