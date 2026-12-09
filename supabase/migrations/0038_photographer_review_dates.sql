-- When a photographer submitted their profile for approval and when an admin approved it, for the admin panel.
-- Additive: two nullable columns + a trigger that stamps them. Existing grants and RLS policies cover the columns.
ALTER TABLE public.photographers ADD COLUMN IF NOT EXISTS submitted_at timestamptz;
ALTER TABLE public.photographers ADD COLUMN IF NOT EXISTS approved_at timestamptz;

-- Backfill before the trigger exists. Photographers from before the setup wizard submitted on registration.
-- Earlier approval times were never recorded, so approved_at stays empty for them.
-- The updated_at trigger is paused for this one statement so existing rows keep their real updated_at.
-- (The migration runs in one transaction, so no other write can slip through while it is paused.)
ALTER TABLE public.photographers DISABLE TRIGGER update_photographers_updated_at;
UPDATE public.photographers SET submitted_at = created_at WHERE onboarding_completed AND submitted_at IS NULL;
ALTER TABLE public.photographers ENABLE TRIGGER update_photographers_updated_at;

-- Set by the database only, never taken from a client write (a photographer can update their own row under RLS):
-- submitted_at = when setup was finished (onboarding_completed false -> true),
-- approved_at = when status last became 'approved'.
CREATE OR REPLACE FUNCTION public.stamp_photographer_review_dates()
RETURNS TRIGGER AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.submitted_at := CASE WHEN NEW.onboarding_completed THEN now() END;
        NEW.approved_at := CASE WHEN NEW.status = 'approved' THEN now() END;
        RETURN NEW;
    END IF;
    NEW.submitted_at := OLD.submitted_at;
    NEW.approved_at := OLD.approved_at;
    IF NEW.onboarding_completed AND NOT OLD.onboarding_completed THEN
        NEW.submitted_at := now();
    END IF;
    IF NEW.status = 'approved' AND OLD.status IS DISTINCT FROM 'approved' THEN
        NEW.approved_at := now();
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = '';

CREATE TRIGGER stamp_photographer_review_dates_trigger
    BEFORE INSERT OR UPDATE ON public.photographers
    FOR EACH ROW EXECUTE FUNCTION public.stamp_photographer_review_dates();
