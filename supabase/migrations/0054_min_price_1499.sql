-- Minimum price lowered from 1999 to 1499 (base and offer). Only loosens the checks of 0022: every existing row passes.
ALTER TABLE public.packages
    DROP CONSTRAINT IF EXISTS packages_offer_price_min,
    DROP CONSTRAINT IF EXISTS packages_base_price_min;
ALTER TABLE public.packages
    ADD CONSTRAINT packages_offer_price_min CHECK (offer_price >= 1499),
    ADD CONSTRAINT packages_base_price_min CHECK (base_price >= 1499);
