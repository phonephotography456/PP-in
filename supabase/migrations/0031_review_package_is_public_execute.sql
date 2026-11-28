-- Phase 11: least-privilege EXECUTE on public.review_package_is_public (SECURITY DEFINER).
--
-- 0019 granted EXECUTE to authenticated and service_role only, but Postgres also grants EXECUTE to PUBLIC on every new
-- function, so anon could call it (e.g. PostgREST /rpc/review_package_is_public). Its only caller is the
-- service_reviews_reviewer_insert_own policy; anon has no INSERT privilege on service_reviews, so that policy is never
-- evaluated for anon and nothing anon does needs this function. The function only returns whether a package is
-- published for an approved photographer (already public), so this is hardening, not a data leak fix.
--
-- Locally, 0019 ran as supabase_admin, which then owns the function and granted the PUBLIC/anon EXECUTE; postgres can
-- only revoke grants it made itself. Owner is normalised to postgres first (a no-op where postgres already owns it,
-- e.g. hosted `supabase db push`), which rewrites the existing grants with postgres as grantor.

ALTER FUNCTION public.review_package_is_public(uuid, uuid, uuid) OWNER TO postgres;
REVOKE EXECUTE ON FUNCTION public.review_package_is_public(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_package_is_public(uuid, uuid, uuid) TO authenticated, service_role;
