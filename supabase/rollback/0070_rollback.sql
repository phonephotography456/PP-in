-- Back to 0069: old profile URLs of renamed photographers return 404 again. Deploy the previous application code first.
DROP TRIGGER IF EXISTS photographers_record_slug_change ON public.photographers;
DROP FUNCTION IF EXISTS public.record_photographer_slug_change();
DROP TABLE IF EXISTS public.photographer_slug_redirects;
