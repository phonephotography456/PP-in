-- State and city: a photographer chooses them during the setup wizard; once setup is finished
-- (onboarding_completed), only an admin can change them.
-- Replaces guard_photographer_privileged_columns with the same checks plus this one. No table, column, grant or
-- policy changes; the existing trigger keeps calling the function.
CREATE OR REPLACE FUNCTION public.guard_photographer_privileged_columns()
RETURNS TRIGGER AS $$
BEGIN
    IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
        IF NEW.status IS DISTINCT FROM OLD.status OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
            RAISE EXCEPTION 'Only admins can change photographer status or ownership'
                USING ERRCODE = '42501';
        END IF;
        IF OLD.onboarding_completed
           AND (NEW.state_id IS DISTINCT FROM OLD.state_id OR NEW.city_id IS DISTINCT FROM OLD.city_id) THEN
            RAISE EXCEPTION 'Only an admin can change your state or city'
                USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SET search_path = '';
