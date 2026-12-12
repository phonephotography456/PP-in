-- A mobile number belongs to one photographer only, across both phone and WhatsApp (the same photographer may use one
-- number for both). Additive: one trigger. Only new or changed numbers are checked, so rows that already share a number
-- keep saving until that number is edited. A unique index cannot express the cross-column rule.
CREATE OR REPLACE FUNCTION public.guard_photographer_unique_numbers()
RETURNS trigger AS $$
DECLARE
    f record;
BEGIN
    FOR f IN
        SELECT label, right(regexp_replace(new_value, '\D', '', 'g'), 10) AS n,
               right(regexp_replace(coalesce(old_value, ''), '\D', '', 'g'), 10) AS old_n
        FROM (VALUES
            ('phone', NEW.phone, CASE WHEN TG_OP = 'UPDATE' THEN OLD.phone END),
            ('WhatsApp', NEW.whatsapp, CASE WHEN TG_OP = 'UPDATE' THEN OLD.whatsapp END)
        ) AS v(label, new_value, old_value)
    LOOP
        CONTINUE WHEN coalesce(f.n, '') = '' OR f.n = f.old_n;
        -- Serialises concurrent saves of the same number until commit.
        PERFORM pg_advisory_xact_lock(hashtext(f.n));
        IF EXISTS (
            SELECT 1 FROM public.photographers p
            WHERE p.id <> NEW.id
              AND f.n IN (right(regexp_replace(p.phone, '\D', '', 'g'), 10), right(regexp_replace(p.whatsapp, '\D', '', 'g'), 10))
        ) THEN
            RAISE EXCEPTION 'This % number is already used by another photographer.', f.label USING ERRCODE = 'P0001';
        END IF;
    END LOOP;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';

REVOKE ALL ON FUNCTION public.guard_photographer_unique_numbers() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS photographers_unique_numbers ON public.photographers;
CREATE TRIGGER photographers_unique_numbers BEFORE INSERT OR UPDATE OF phone, whatsapp ON public.photographers
    FOR EACH ROW EXECUTE FUNCTION public.guard_photographer_unique_numbers();
