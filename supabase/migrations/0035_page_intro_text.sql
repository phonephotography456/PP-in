-- Admin-written bottom paragraph for state, city and service pages. NULL keeps the automatic intro
-- (photographer count, cities, lowest price). Additive; existing grants and RLS policies cover the new column.
ALTER TABLE public.states ADD COLUMN IF NOT EXISTS intro_text text;
ALTER TABLE public.cities ADD COLUMN IF NOT EXISTS intro_text text;
ALTER TABLE public.services ADD COLUMN IF NOT EXISTS intro_text text;
