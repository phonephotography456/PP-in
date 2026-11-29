-- Admin-set page hero for state, city and service pages: banner image, custom H1 and (state/city) description.
-- All nullable and additive: NULL keeps the auto-generated heading/intro. services.description already exists.
-- Table-level grants and RLS policies on these tables already cover new columns; nothing else changes.
ALTER TABLE public.states
    ADD COLUMN IF NOT EXISTS banner_image_url text,
    ADD COLUMN IF NOT EXISTS heading varchar(200),
    ADD COLUMN IF NOT EXISTS description text;

ALTER TABLE public.cities
    ADD COLUMN IF NOT EXISTS banner_image_url text,
    ADD COLUMN IF NOT EXISTS heading varchar(200),
    ADD COLUMN IF NOT EXISTS description text;

ALTER TABLE public.services
    ADD COLUMN IF NOT EXISTS banner_image_url text,
    ADD COLUMN IF NOT EXISTS heading varchar(200);
