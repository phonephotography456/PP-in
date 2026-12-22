-- Back to 0070: areas are removed (photographers keep state and city). Deploy the previous application code first.
DROP TRIGGER IF EXISTS photographers_check_area ON public.photographers;
DROP FUNCTION IF EXISTS public.check_photographer_area();
ALTER TABLE public.photographers DROP COLUMN IF EXISTS area_id;
DROP TABLE IF EXISTS public.areas;
