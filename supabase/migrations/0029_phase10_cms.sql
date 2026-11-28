-- Phase 10: CMS. Blog posts and custom SEO landing pages, both edited by admins only.
-- Content is the shared rich-text editor's document (ProseMirror JSON), sanitised by the app before it is stored
-- and rendered from a node whitelist (never as raw HTML).
-- Landing page filters point at the existing master data (no copies); ON DELETE RESTRICT so deleting a service,
-- location, brand or model that a landing page uses is refused instead of silently widening the page's results.

CREATE TYPE public.content_status AS ENUM ('draft', 'published');

CREATE TABLE public.blog_posts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    title varchar(200) NOT NULL,
    slug varchar(120) NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    excerpt text CHECK (char_length(excerpt) <= 500),
    featured_image_url text,
    content jsonb NOT NULL DEFAULT '{"type":"doc","content":[]}',
    seo_title varchar(200),
    meta_description varchar(300),
    is_indexable boolean NOT NULL DEFAULT true,
    status public.content_status NOT NULL DEFAULT 'draft',
    published_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (pg_column_size(content) <= 1000000)
);
CREATE INDEX blog_posts_published_idx ON public.blog_posts (published_at DESC) WHERE status = 'published';

CREATE TABLE public.landing_pages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name varchar(200) NOT NULL,
    slug varchar(120) NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    banner_image_url text,
    banner_heading varchar(200),
    banner_subtitle varchar(500),
    seo_title varchar(200),
    meta_description varchar(300),
    is_indexable boolean NOT NULL DEFAULT true,
    status public.content_status NOT NULL DEFAULT 'draft',
    content jsonb NOT NULL DEFAULT '{"type":"doc","content":[]}',
    service_id uuid REFERENCES public.services(id) ON DELETE RESTRICT,
    state_id uuid REFERENCES public.states(id) ON DELETE RESTRICT,
    city_id uuid REFERENCES public.cities(id) ON DELETE RESTRICT,
    min_price numeric(10, 2) CHECK (min_price >= 0),
    max_price numeric(10, 2) CHECK (max_price >= 0),
    brand_id uuid REFERENCES public.smartphone_brands(id) ON DELETE RESTRICT,
    model_id uuid REFERENCES public.smartphone_models(id) ON DELETE RESTRICT,
    published_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK (min_price IS NULL OR max_price IS NULL OR min_price <= max_price),
    CHECK (city_id IS NULL OR state_id IS NOT NULL),
    CHECK (pg_column_size(content) <= 1000000)
);
CREATE INDEX landing_pages_service_idx ON public.landing_pages (service_id);
CREATE INDEX landing_pages_state_idx ON public.landing_pages (state_id);
CREATE INDEX landing_pages_city_idx ON public.landing_pages (city_id);
CREATE INDEX landing_pages_brand_idx ON public.landing_pages (brand_id);
CREATE INDEX landing_pages_model_idx ON public.landing_pages (model_id);

-- The city must be in the chosen state, and the model must be of the chosen brand.
CREATE OR REPLACE FUNCTION public.check_landing_page_filters()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    IF NEW.city_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.cities WHERE id = NEW.city_id AND state_id = NEW.state_id) THEN
        RAISE EXCEPTION 'The city must belong to the selected state.';
    END IF;
    IF NEW.model_id IS NOT NULL AND NEW.brand_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.smartphone_models WHERE id = NEW.model_id AND brand_id = NEW.brand_id) THEN
        RAISE EXCEPTION 'The smartphone model must belong to the selected brand.';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER landing_pages_check_filters
    BEFORE INSERT OR UPDATE ON public.landing_pages
    FOR EACH ROW EXECUTE FUNCTION public.check_landing_page_filters();

-- First publish date is kept when a page is unpublished and published again.
CREATE OR REPLACE FUNCTION public.set_content_published_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
    IF NEW.status = 'published' AND NEW.published_at IS NULL THEN
        NEW.published_at := now();
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER blog_posts_published_at BEFORE INSERT OR UPDATE ON public.blog_posts
    FOR EACH ROW EXECUTE FUNCTION public.set_content_published_at();
CREATE TRIGGER landing_pages_published_at BEFORE INSERT OR UPDATE ON public.landing_pages
    FOR EACH ROW EXECUTE FUNCTION public.set_content_published_at();

CREATE TRIGGER update_blog_posts_updated_at BEFORE UPDATE ON public.blog_posts
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER update_landing_pages_updated_at BEFORE UPDATE ON public.landing_pages
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- RLS: visitors read published rows only; admins do everything. Drafts are never visible to anon or non-admins.
ALTER TABLE public.blog_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.landing_pages ENABLE ROW LEVEL SECURITY;

CREATE POLICY "blog_posts_public_read_published" ON public.blog_posts
    FOR SELECT USING (status = 'published');
CREATE POLICY "blog_posts_admin_all" ON public.blog_posts
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

CREATE POLICY "landing_pages_public_read_published" ON public.landing_pages
    FOR SELECT USING (status = 'published');
CREATE POLICY "landing_pages_admin_all" ON public.landing_pages
    FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

GRANT SELECT ON public.blog_posts, public.landing_pages TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.blog_posts, public.landing_pages TO authenticated;
