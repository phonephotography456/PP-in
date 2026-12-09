-- DB-009: drop indexes whose columns are the leading columns of another non-partial btree index on the same table.
-- The wider index serves the same lookups, so these only added work to every write. No data, constraint or policy
-- changes. DROP INDEX locks the table for a moment; give up rather than queue behind a long transaction.
-- Rollback: CREATE INDEX <name> ON public.<table> (<column>); with the column given on each line.

SET lock_timeout = '5s';

DROP INDEX IF EXISTS public.cities_state_id_idx;                      -- (state_id)
DROP INDEX IF EXISTS public.package_images_package_id_idx;            -- (package_id)
DROP INDEX IF EXISTS public.packages_photographer_id_idx;             -- (photographer_id)
DROP INDEX IF EXISTS public.packages_status_idx;                      -- (status)
DROP INDEX IF EXISTS public.photographer_phones_photographer_id_idx;  -- (photographer_id)
DROP INDEX IF EXISTS public.photographer_services_photographer_id_idx; -- (photographer_id)
DROP INDEX IF EXISTS public.photographers_status_idx;                 -- (status)
DROP INDEX IF EXISTS public.portfolio_images_segment_id_idx;          -- (segment_id)
DROP INDEX IF EXISTS public.portfolio_images_status_idx;              -- (status)
DROP INDEX IF EXISTS public.portfolio_segments_photographer_id_idx;   -- (photographer_id)
DROP INDEX IF EXISTS public.service_reviews_photographer_id_idx;      -- (photographer_id)
DROP INDEX IF EXISTS public.service_reviews_status_idx;               -- (status)
DROP INDEX IF EXISTS public.smartphone_models_brand_id_idx;           -- (brand_id)

RESET lock_timeout;
