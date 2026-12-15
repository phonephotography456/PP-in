-- Manual rollback of 0056 and 0057 (not run by the migration tool). Restores the previous policies, indexes and trigger.
-- Run as the postgres role in one transaction, then: supabase migration repair --status reverted 0056 0057
SET lock_timeout = '5s';

ALTER POLICY blog_posts_admin_all ON public.blog_posts TO public;
ALTER POLICY cities_admin_all ON public.cities TO public;
ALTER POLICY homepage_banners_admin_all ON public.homepage_banners TO public;
ALTER POLICY homepage_featured_items_admin_all ON public.homepage_featured_items TO public;
ALTER POLICY homepage_sections_admin_all ON public.homepage_sections TO public;
ALTER POLICY landing_pages_admin_all ON public.landing_pages TO public;
ALTER POLICY package_images_admin_all ON public.package_images TO public;
ALTER POLICY packages_admin_all ON public.packages TO public;
ALTER POLICY photographer_category_limits_admin_all ON public.photographer_category_limits TO public;
ALTER POLICY photographer_phones_admin_all ON public.photographer_phones TO public;
ALTER POLICY photographer_services_admin_all ON public.photographer_services TO public;
ALTER POLICY photographers_admin_all ON public.photographers TO public;
ALTER POLICY portfolio_images_admin_all ON public.portfolio_images TO public;
ALTER POLICY portfolio_segments_admin_all ON public.portfolio_segments TO public;
ALTER POLICY ranking_rules_admin ON public.ranking_rules TO public;
ALTER POLICY service_reviews_admin_all ON public.service_reviews TO public;
ALTER POLICY services_admin_all ON public.services TO public;
ALTER POLICY smartphone_brands_admin_all ON public.smartphone_brands TO public;
ALTER POLICY smartphone_models_admin_all ON public.smartphone_models TO public;
ALTER POLICY sponsored_admin ON public.sponsored_placements TO public;
ALTER POLICY states_admin_all ON public.states TO public;
ALTER POLICY photographers_owner_insert_pending ON public.photographers TO public;
ALTER POLICY service_reviews_reviewer_insert_own ON public.service_reviews TO public;
ALTER POLICY service_reviews_reviewer_read_own ON public.service_reviews TO public;
ALTER POLICY photographers_owner_read_own ON public.photographers TO public USING (public.is_photographer_owner(id));
ALTER POLICY photographers_owner_update_own ON public.photographers TO public USING (public.is_photographer_owner(id));
ALTER POLICY packages_owner_all ON public.packages TO public USING (public.is_photographer_owner(photographer_id));
ALTER POLICY photographer_phones_owner_all ON public.photographer_phones TO public USING (public.is_photographer_owner(photographer_id));
ALTER POLICY photographer_services_owner_all ON public.photographer_services TO public USING (public.is_photographer_owner(photographer_id));
ALTER POLICY portfolio_segments_owner_all ON public.portfolio_segments TO public USING (public.is_photographer_owner(photographer_id));
ALTER POLICY package_images_owner_all ON public.package_images TO public USING (EXISTS (SELECT 1 FROM public.packages p WHERE p.id = package_images.package_id AND public.is_photographer_owner(p.photographer_id)));
ALTER POLICY portfolio_images_owner_all ON public.portfolio_images TO public USING (EXISTS (SELECT 1 FROM public.portfolio_segments ps WHERE ps.id = portfolio_images.segment_id AND public.is_photographer_owner(ps.photographer_id)));
ALTER POLICY contact_leads_admin_read ON public.contact_leads USING (public.is_admin());
ALTER POLICY contact_messages_admin_all ON public.contact_messages USING (public.is_admin()) WITH CHECK (public.is_admin());
ALTER POLICY site_settings_admin_all ON public.site_settings TO public USING (public.is_admin());
ALTER POLICY team_members_admin_all ON public.team_members TO public USING (public.is_admin());
ALTER POLICY packages_public_read_published ON public.packages USING (status = 'published' AND EXISTS (SELECT 1 FROM public.photographers WHERE photographers.id = packages.photographer_id AND photographers.status = 'approved') AND public.service_within_category_limit(photographer_id, service_id));
ALTER POLICY photographer_services_public_read ON public.photographer_services USING (EXISTS (SELECT 1 FROM public.photographers WHERE photographers.id = photographer_services.photographer_id AND photographers.status = 'approved') AND public.service_within_category_limit(photographer_id, service_id));

DROP INDEX IF EXISTS public.packages_admin_list_idx, public.portfolio_images_updated_idx, public.portfolio_images_status_updated_id_idx, public.service_reviews_submitted_idx;
CREATE INDEX IF NOT EXISTS portfolio_images_status_updated_idx ON public.portfolio_images (status, updated_at DESC);
DROP TRIGGER IF EXISTS rank_on_reviews ON public.service_reviews;
CREATE TRIGGER rank_on_reviews AFTER INSERT OR UPDATE OR DELETE ON public.service_reviews
    FOR EACH STATEMENT EXECUTE FUNCTION public.refresh_package_rank_trigger();
ALTER FUNCTION public.refresh_package_rank() RESET work_mem;
