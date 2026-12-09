-- State and city: a photographer sets them once (while no city is saved yet, during setup or later in their profile);
-- after that only an admin can change them. 0039 locked them only after setup was finished, which left photographers
-- who finished setup without a location unable to add one, and let a location be changed during setup.
-- Replaces guard_photographer_privileged_columns with the same checks, the location condition changed.
-- No table, column, grant, policy or data changes; the existing trigger keeps calling the function.
CREATE OR REPLACE FUNCTION public.guard_photographer_privileged_columns()
RETURNS TRIGGER AS $$
BEGIN
    IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
        IF NEW.status IS DISTINCT FROM OLD.status OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
            RAISE EXCEPTION 'Only admins can change photographer status or ownership'
                USING ERRCODE = '42501';
        END IF;
        IF OLD.city_id IS NOT NULL
           AND (NEW.state_id IS DISTINCT FROM OLD.state_id OR NEW.city_id IS DISTINCT FROM OLD.city_id) THEN
            RAISE EXCEPTION 'Only an admin can change your state or city'
                USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = '';
