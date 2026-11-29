-- Guided 5-step setup for new photographers. Existing photographers are marked as done (DEFAULT true while adding the
-- column); rows created afterwards start at false (DEFAULT switched to false), so only new signups see the setup.
-- Additive; existing grants and RLS policies (owner update, guard trigger) cover the new column.
ALTER TABLE public.photographers ADD COLUMN IF NOT EXISTS onboarding_completed boolean NOT NULL DEFAULT true;
ALTER TABLE public.photographers ALTER COLUMN onboarding_completed SET DEFAULT false;
