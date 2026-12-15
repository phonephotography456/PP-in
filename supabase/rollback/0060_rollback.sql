-- Back to 0059: deploy the previous application code first (the current code selects photographers.is_draft).
SET lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.guard_photographer_privileged_columns()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
    IF auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
        IF NEW.status IS DISTINCT FROM OLD.status OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
            RAISE EXCEPTION 'Only admins can change photographer status or ownership'
                USING ERRCODE = '42501';
        END IF;
        IF NEW.category IS DISTINCT FROM OLD.category OR NEW.new_until IS DISTINCT FROM OLD.new_until THEN
            RAISE EXCEPTION 'Only admins can change the photographer category'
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
$function$;

DROP INDEX IF EXISTS public.photographers_draft_idx;
ALTER TABLE public.photographers DROP COLUMN IF EXISTS is_draft;
