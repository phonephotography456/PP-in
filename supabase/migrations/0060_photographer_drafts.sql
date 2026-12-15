-- Photographer drafts (bulk Excel import). An imported photographer is a draft until an admin publishes it: the Drafts
-- page lists is_draft AND status = 'pending'; the Photographers page leaves those rows out. Self-registered sign-ups
-- keep is_draft = false, so the existing registration and approval flow is unchanged.
-- Additive: one column (existing rows get false), one partial index, and the privileged-column guard also protects it.
-- Not exposed to anon: the public reads name their columns and anon has no grant on this one.
SET lock_timeout = '5s';

ALTER TABLE public.photographers ADD COLUMN IF NOT EXISTS is_draft boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS photographers_draft_idx ON public.photographers (created_at DESC, id DESC) WHERE is_draft;

-- Same function as 0050 plus one check: only an admin changes is_draft.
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
        IF NEW.is_draft IS DISTINCT FROM OLD.is_draft THEN
            RAISE EXCEPTION 'Only admins can change the draft flag'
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
