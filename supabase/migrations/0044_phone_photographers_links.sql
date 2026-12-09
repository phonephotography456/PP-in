-- The public pages moved from /photographers/... to /phone-photographers/... (old URLs redirect permanently).
-- Rewrite links the admin or the seed stored in data, so they point at the new URLs directly instead of via a redirect.
-- Only rows that contain an old link are touched (idempotent; rows without one keep their updated_at).
UPDATE public.homepage_banners
   SET link_url = regexp_replace(link_url, '^(https?://[^/]+)?/photographers(/|$|\?)', '\1/phone-photographers\2')
 WHERE link_url ~ '^(https?://[^/]+)?/photographers(/|$|\?)';

UPDATE public.homepage_featured_items
   SET link_url = regexp_replace(link_url, '^(https?://[^/]+)?/photographers(/|$|\?)', '\1/phone-photographers\2')
 WHERE link_url ~ '^(https?://[^/]+)?/photographers(/|$|\?)';

-- Rich-text content (links are stored as "href":"…"): only the quoted link value that starts with /photographers.
UPDATE public.blog_posts
   SET content = replace(replace(content::text, '"/photographers/', '"/phone-photographers/'), '"/photographers"', '"/phone-photographers"')::jsonb
 WHERE content::text ~ '"/photographers("|/)';

UPDATE public.landing_pages
   SET content = replace(replace(content::text, '"/photographers/', '"/phone-photographers/'), '"/photographers"', '"/phone-photographers"')::jsonb
 WHERE content::text ~ '"/photographers("|/)';
