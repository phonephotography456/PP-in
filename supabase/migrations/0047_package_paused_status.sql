-- Photographers can hide one of their live packages from the public site and show it again, without admin review:
-- a new status "paused". Public pages only read 'published' packages, so a paused one disappears from them as is.
-- Additive: one enum value, and guard_package_owner_changes (0022) with one extra allowed move for owners:
-- published <-> paused. Everything else (admin-only publish, "inactive" is admin-only, banner image needed to publish)
-- is unchanged; the existing banner-image trigger also applies when a paused package is shown again.
ALTER TYPE public.package_status ADD VALUE IF NOT EXISTS 'paused';

CREATE OR REPLACE FUNCTION public.guard_package_owner_changes()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
    IF auth.uid() IS NULL OR public.is_admin() THEN
        RETURN NEW;
    END IF;
    IF public.photographer_content_locked(COALESCE(NEW.photographer_id, OLD.photographer_id)) THEN
        RAISE EXCEPTION 'This account can no longer change packages' USING ERRCODE = '42501';
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NEW.status <> 'draft' THEN
            RAISE EXCEPTION 'New packages must start as draft' USING ERRCODE = '42501';
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM public.photographer_services ps
            JOIN public.services s ON s.id = ps.service_id
            WHERE ps.photographer_id = NEW.photographer_id AND ps.service_id = NEW.service_id AND s.status = 'active'
        ) THEN
            RAISE EXCEPTION 'Add an active service before creating its packages' USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END IF;

    -- UPDATE
    IF NEW.photographer_id <> OLD.photographer_id OR NEW.service_id <> OLD.service_id OR NEW.level <> OLD.level THEN
        RAISE EXCEPTION 'Package owner, service and level cannot be changed' USING ERRCODE = '42501';
    END IF;

    IF NEW.status IS DISTINCT FROM OLD.status
       AND NOT (OLD.status = 'published' AND NEW.status = 'paused')
       AND NOT (OLD.status = 'paused' AND NEW.status = 'published') THEN
        -- Owners may only move between draft and pending_review (publishing is an admin decision).
        IF OLD.status = 'inactive' OR NEW.status NOT IN ('draft', 'pending_review') THEN
            RAISE EXCEPTION 'Only an admin can set package status to %', NEW.status USING ERRCODE = '42501';
        END IF;
    END IF;
    RETURN NEW;
END;
$function$
;
