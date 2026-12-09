-- A photographer whose city is not in the list can type their place (signup "Other" option). Additive: one nullable
-- column; city_id stays NULL until an admin picks a real city (which clears other_city).
ALTER TABLE public.photographers ADD COLUMN IF NOT EXISTS other_city varchar(100);

-- guard_photographer_privileged_columns (0040) with the location lock extended: once a city OR a typed place is saved,
-- only an admin can change state, city or the typed place. Same checks otherwise; the existing trigger keeps calling it.
CREATE OR REPLACE FUNCTION public.guard_photographer_privileged_columns()
RETURNS TRIGGER AS $$
BEGIN
    IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
        IF NEW.status IS DISTINCT FROM OLD.status OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
            RAISE EXCEPTION 'Only admins can change photographer status or ownership'
                USING ERRCODE = '42501';
        END IF;
        IF (OLD.city_id IS NOT NULL OR OLD.other_city IS NOT NULL)
           AND (NEW.state_id IS DISTINCT FROM OLD.state_id OR NEW.city_id IS DISTINCT FROM OLD.city_id
                OR NEW.other_city IS DISTINCT FROM OLD.other_city) THEN
            RAISE EXCEPTION 'Only an admin can change your state or city'
                USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = '';
