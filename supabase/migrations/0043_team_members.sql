-- Editorial team (editors and moderators) shown as author / reviewer on blog posts. Admins manage them; visitors
-- can read active members only. Blog posts point at them with ON DELETE SET NULL, so deleting a member never deletes a post.
CREATE TABLE IF NOT EXISTS public.team_members (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name varchar(120) NOT NULL,
    role varchar(20) NOT NULL CHECK (role IN ('editor', 'moderator')),
    image_url text,
    bio text CHECK (char_length(bio) <= 600),
    social jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(social) = 'array' AND pg_column_size(social) <= 8000),
    is_active boolean NOT NULL DEFAULT true,
    sort_order integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_members_order_idx ON public.team_members (sort_order, name);

ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;

CREATE POLICY "team_members_public_read_active" ON public.team_members
    FOR SELECT USING (is_active);
CREATE POLICY "team_members_admin_all" ON public.team_members
    FOR ALL USING (public.is_admin());

-- Default privileges would give anon/authenticated every table privilege (see 0030); keep least privilege.
REVOKE ALL ON public.team_members FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.team_members TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.team_members TO authenticated;

CREATE TRIGGER update_team_members_updated_at
    BEFORE UPDATE ON public.team_members
    FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.blog_posts
    ADD COLUMN IF NOT EXISTS author_id uuid REFERENCES public.team_members(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS reviewer_id uuid REFERENCES public.team_members(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS blog_posts_author_idx ON public.blog_posts (author_id);
CREATE INDEX IF NOT EXISTS blog_posts_reviewer_idx ON public.blog_posts (reviewer_id);
