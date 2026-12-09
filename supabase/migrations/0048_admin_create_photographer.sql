-- Admin adds a photographer with an email and password (no service-role key on the app server).
-- Additive: one function. Only an admin can run it (is_admin() reads the caller's JWT). It creates a confirmed
-- email/password login with role=photographer in app_metadata, plus the pending photographer profile, and returns
-- the profile id. The admin then fills the profile through the normal setup steps.
CREATE OR REPLACE FUNCTION public.admin_create_photographer(p_email text, p_password text, p_name text)
RETURNS uuid AS $$
DECLARE
    v_email text := lower(btrim(p_email));
    v_user  uuid := gen_random_uuid();
    v_id    uuid := gen_random_uuid();
BEGIN
    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
    END IF;
    IF length(p_password) < 8 OR length(p_password) > 72 THEN
        RAISE EXCEPTION 'Password must be 8-72 characters.' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = v_email) THEN
        RAISE EXCEPTION 'This email is already registered.' USING ERRCODE = 'P0001';
    END IF;

    INSERT INTO auth.users (
        instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        confirmation_token, recovery_token, email_change, email_change_token_new
    ) VALUES (
        '00000000-0000-0000-0000-000000000000', v_user, 'authenticated', 'authenticated', v_email,
        extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"],"role":"photographer"}'::jsonb,
        jsonb_build_object('signup_role', 'photographer', 'business_name', btrim(p_name), 'email_verified', true),
        now(), now(), '', '', '', ''
    );
    INSERT INTO auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    VALUES (v_user::text, v_user,
        jsonb_build_object('sub', v_user::text, 'email', v_email, 'email_verified', true), 'email', now(), now(), now());

    INSERT INTO public.photographers (id, user_id, business_name, slug, email, status)
    VALUES (v_id, v_user, left(btrim(p_name), 150),
        coalesce(nullif(left(regexp_replace(lower(btrim(p_name)), '[^a-z0-9]+', '-', 'g'), 60), ''), 'photographer')
            || '-' || substr(replace(v_user::text, '-', ''), 1, 6),
        v_email, 'pending');
    RETURN v_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = '';

REVOKE ALL ON FUNCTION public.admin_create_photographer(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_create_photographer(text, text, text) TO authenticated;
