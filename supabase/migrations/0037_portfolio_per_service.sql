-- Portfolio = one segment per service the photographer offers (segment slug = service slug, which the public service
-- page already uses to pick portfolio images), each with photos and up to 3 YouTube video links.
-- Additive: new column + backfill of missing segments. Existing segments, images, grants and RLS policies
-- (portfolio_segments_owner_all, guard_portfolio_segments_locked_trigger) are unchanged and cover the new column.
ALTER TABLE public.portfolio_segments ADD COLUMN IF NOT EXISTS video_urls text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.portfolio_segments ADD CONSTRAINT portfolio_segments_video_urls_max
    CHECK (cardinality(video_urls) <= 3);

-- Every photographer + service with at least one package that is not deactivated gets its portfolio segment.
-- New ones are created by the app when a package is saved.
INSERT INTO public.portfolio_segments (photographer_id, name, slug)
SELECT DISTINCT p.photographer_id, s.name, s.slug
FROM public.packages p
JOIN public.services s ON s.id = p.service_id
WHERE p.status <> 'inactive'
ON CONFLICT (photographer_id, slug) DO NOTHING;
