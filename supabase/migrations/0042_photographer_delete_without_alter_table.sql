-- DB-023: photographer deletion still used ALTER TABLE ... DISABLE / ENABLE TRIGGER (0010 replaced it in the other two
-- cascade functions). That locks package_images against every other writer until the deleting transaction ends.
-- Use the same transaction-local flag instead. What gets deleted, the actor check and the grants are unchanged.
-- Rollback: re-run the function from 0005, then ALTER FUNCTION public.cascade_photographer_deletion() SET search_path = '';

CREATE OR REPLACE FUNCTION public.cascade_photographer_deletion()
RETURNS TRIGGER AS $$
DECLARE
    v_actor UUID := auth.uid();
    v_is_admin BOOLEAN := public.is_admin();
    v_is_owner BOOLEAN := public.is_photographer_owner(OLD.id);
BEGIN
    -- Actor check: only photographer owner or admin can delete
    IF NOT (v_is_owner OR v_is_admin) THEN
        RAISE EXCEPTION 'Insufficient privileges to delete photographer profile';
    END IF;
    
    -- Parent-exists guard: photographer must exist
    IF NOT EXISTS (SELECT 1 FROM public.photographers WHERE id = OLD.id) THEN
        RAISE EXCEPTION 'Photographer not found';
    END IF;
    
    -- Delete portfolio images for segments belonging to this photographer
    DELETE FROM public.portfolio_images
    WHERE segment_id IN (
        SELECT id FROM public.portfolio_segments WHERE photographer_id = OLD.id
    );
    
    -- Delete portfolio segments
    DELETE FROM public.portfolio_segments
    WHERE photographer_id = OLD.id;
    
    -- Delete package images for packages belonging to this photographer. The flag tells
    -- validate_package_image_count not to send the packages back to review.
    PERFORM set_config('app.cascade_delete', '1', true);
    DELETE FROM public.package_images
    WHERE package_id IN (
        SELECT id FROM public.packages WHERE photographer_id = OLD.id
    );
    PERFORM set_config('app.cascade_delete', '', true);
    
    -- Delete packages
    DELETE FROM public.packages
    WHERE photographer_id = OLD.id;
    
    -- Delete photographer_services
    DELETE FROM public.photographer_services
    WHERE photographer_id = OLD.id;
    
    -- Delete photographer_phones (renamed from photographer_devices)
    DELETE FROM public.photographer_phones
    WHERE photographer_id = OLD.id;
    
    -- Delete service_reviews for this photographer
    DELETE FROM public.service_reviews
    WHERE photographer_id = OLD.id;
    
    -- Set homepage_featured_items photographer_id to NULL
    UPDATE public.homepage_featured_items
    SET photographer_id = NULL
    WHERE photographer_id = OLD.id;
    
    RETURN OLD;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';
