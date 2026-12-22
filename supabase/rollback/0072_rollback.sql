-- Back to 0071: old city URLs of renamed cities return 404 again (page text already moved stays under the new path).
-- Deploy the previous application code first.
DROP TRIGGER IF EXISTS cities_record_slug_change ON public.cities;
DROP FUNCTION IF EXISTS public.record_city_slug_change();
DROP TABLE IF EXISTS public.city_slug_redirects;
