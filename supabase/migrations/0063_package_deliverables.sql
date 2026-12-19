-- Mandatory package facts (Google suggestion): number of reels, number of edited photos, delivery time in days.
-- Nullable so packages created before this stay live; the panel form and bulk import require all three on every
-- new or edited package. Bounds mirror DELIVERABLES in src/lib/format.ts.

ALTER TABLE public.packages
    ADD COLUMN IF NOT EXISTS reels_count integer,
    ADD COLUMN IF NOT EXISTS edited_photos_count integer,
    ADD COLUMN IF NOT EXISTS delivery_days integer;

ALTER TABLE public.packages
    ADD CONSTRAINT packages_reels_count_range CHECK (reels_count BETWEEN 0 AND 9999),
    ADD CONSTRAINT packages_edited_photos_count_range CHECK (edited_photos_count BETWEEN 1 AND 9999),
    ADD CONSTRAINT packages_delivery_days_range CHECK (delivery_days BETWEEN 1 AND 365);
