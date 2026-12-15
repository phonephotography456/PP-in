-- Performance: RLS policies were calling functions once per row. No access rule changes: only which role a policy
-- applies to and how often its condition is evaluated. See PP_IN_SLOW_QUERY_ANALYSIS.md.
-- ALTER POLICY is catalog-only (no table rewrite, no data change); it takes a brief exclusive lock per table.
SET lock_timeout = '5s';

-- 1. Admin and owner policies can never pass for anon (auth.uid() is null), yet they applied to PUBLIC, so every
--    anonymous query evaluated them for every row.
ALTER POLICY blog_posts_admin_all ON public.blog_posts TO authenticated;
ALTER POLICY cities_admin_all ON public.cities TO authenticated;
ALTER POLICY homepage_banners_admin_all ON public.homepage_banners TO authenticated;
ALTER POLICY homepage_featured_items_admin_all ON public.homepage_featured_items TO authenticated;
ALTER POLICY homepage_sections_admin_all ON public.homepage_sections TO authenticated;
ALTER POLICY landing_pages_admin_all ON public.landing_pages TO authenticated;
ALTER POLICY package_images_admin_all ON public.package_images TO authenticated;
ALTER POLICY packages_admin_all ON public.packages TO authenticated;
ALTER POLICY photographer_category_limits_admin_all ON public.photographer_category_limits TO authenticated;
ALTER POLICY photographer_phones_admin_all ON public.photographer_phones TO authenticated;
ALTER POLICY photographer_services_admin_all ON public.photographer_services TO authenticated;
ALTER POLICY photographers_admin_all ON public.photographers TO authenticated;
ALTER POLICY portfolio_images_admin_all ON public.portfolio_images TO authenticated;
ALTER POLICY portfolio_segments_admin_all ON public.portfolio_segments TO authenticated;
ALTER POLICY ranking_rules_admin ON public.ranking_rules TO authenticated;
ALTER POLICY service_reviews_admin_all ON public.service_reviews TO authenticated;
ALTER POLICY services_admin_all ON public.services TO authenticated;
ALTER POLICY smartphone_brands_admin_all ON public.smartphone_brands TO authenticated;
ALTER POLICY smartphone_models_admin_all ON public.smartphone_models TO authenticated;
ALTER POLICY sponsored_admin ON public.sponsored_placements TO authenticated;
ALTER POLICY states_admin_all ON public.states TO authenticated;
ALTER POLICY photographers_owner_insert_pending ON public.photographers TO authenticated;
ALTER POLICY service_reviews_reviewer_insert_own ON public.service_reviews TO authenticated;
ALTER POLICY service_reviews_reviewer_read_own ON public.service_reviews TO authenticated;

-- 2. Ownership: is_photographer_owner(id) ran a query per row. An uncorrelated sub-select is evaluated once per
--    statement and hashed. Same rule: the row belongs to the photographer whose user_id is auth.uid().
ALTER POLICY photographers_owner_read_own ON public.photographers TO authenticated USING (user_id = (SELECT auth.uid()));
ALTER POLICY photographers_owner_update_own ON public.photographers TO authenticated USING (user_id = (SELECT auth.uid()));
ALTER POLICY packages_owner_all ON public.packages TO authenticated
    USING (photographer_id IN (SELECT p.id FROM public.photographers p WHERE p.user_id = (SELECT auth.uid())));
ALTER POLICY photographer_phones_owner_all ON public.photographer_phones TO authenticated
    USING (photographer_id IN (SELECT p.id FROM public.photographers p WHERE p.user_id = (SELECT auth.uid())));
ALTER POLICY photographer_services_owner_all ON public.photographer_services TO authenticated
    USING (photographer_id IN (SELECT p.id FROM public.photographers p WHERE p.user_id = (SELECT auth.uid())));
ALTER POLICY portfolio_segments_owner_all ON public.portfolio_segments TO authenticated
    USING (photographer_id IN (SELECT p.id FROM public.photographers p WHERE p.user_id = (SELECT auth.uid())));
ALTER POLICY package_images_owner_all ON public.package_images TO authenticated
    USING (package_id IN (SELECT k.id FROM public.packages k WHERE k.photographer_id IN (SELECT p.id FROM public.photographers p WHERE p.user_id = (SELECT auth.uid()))));
ALTER POLICY portfolio_images_owner_all ON public.portfolio_images TO authenticated
    USING (segment_id IN (SELECT s.id FROM public.portfolio_segments s WHERE s.photographer_id IN (SELECT p.id FROM public.photographers p WHERE p.user_id = (SELECT auth.uid()))));

-- 3. Unwrapped is_admin() is evaluated per row; (SELECT ...) makes it once per statement.
ALTER POLICY contact_leads_admin_read ON public.contact_leads USING ((SELECT public.is_admin()));
ALTER POLICY contact_messages_admin_all ON public.contact_messages USING ((SELECT public.is_admin())) WITH CHECK ((SELECT public.is_admin()));
ALTER POLICY site_settings_admin_all ON public.site_settings TO authenticated USING ((SELECT public.is_admin()));
ALTER POLICY team_members_admin_all ON public.team_members TO authenticated USING ((SELECT public.is_admin()));

-- 4. Category service limit (0050): the function joins photographer_services for every package. While no category has
--    a limit (the default) it is always true, so check that once per statement and call it only when a limit exists.
ALTER POLICY packages_public_read_published ON public.packages
    USING (
        status = 'published'
        AND EXISTS (SELECT 1 FROM public.photographers WHERE photographers.id = packages.photographer_id AND photographers.status = 'approved')
        AND (
            (SELECT NOT EXISTS (SELECT 1 FROM public.photographer_category_limits l WHERE l.max_services IS NOT NULL))
            OR public.service_within_category_limit(photographer_id, service_id)
        )
    );
ALTER POLICY photographer_services_public_read ON public.photographer_services
    USING (
        EXISTS (SELECT 1 FROM public.photographers WHERE photographers.id = photographer_services.photographer_id AND photographers.status = 'approved')
        AND (
            (SELECT NOT EXISTS (SELECT 1 FROM public.photographer_category_limits l WHERE l.max_services IS NOT NULL))
            OR public.service_within_category_limit(photographer_id, service_id)
        )
    );
