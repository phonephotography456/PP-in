# PP.In: index audit

Updated 2026-12-14.

## Changes

| Index | Query | Size at base volume |
|---|---|--:|
| `packages_admin_list_idx` (new) | Admin packages order | 0.9 MB |
| `portfolio_images_updated_idx` (new) | Admin portfolio, all statuses | 3.5 MB |
| `portfolio_images_status_updated_id_idx` (new) | Admin portfolio by status | 4.3 MB |
| `service_reviews_submitted_idx` (new) | Admin reviews, all statuses | 2.7 MB |
| `portfolio_images_status_updated_idx` (dropped) | Covered by the three-column index | |

Write cost: one more index entry per insert or update on the three tables.

## Considered and not added

- **Trigram indexes.** Public text search ORs columns from four tables, which a trigram index cannot serve. Admin name search and the picker scan 10,000 photographers in about 10–25 ms. Add one when that becomes noticeable.
- **Pagination orderings** for blog, landing and contact lists: existing single-column indexes serve them.
- **`(business_name, id)`** for the picker, categorisation and service count: a sort of 10,000 rows is cheap.
- The 7 December proposals `(photographer_id, status, offer_price)` and `(status, photographer_id, submitted_at)`: no slow plan needed them.

## Nothing else dropped

"Unused" cannot be judged from a small local database. Check `pg_stat_user_indexes` in production for the rows marked "Low-selectivity filter". The test "no index is a leading-column duplicate" passes.

## Inventory (97)

The "Role" column is assigned from each index's definition and the query code. It is not measured usage.

| Table | Index | Type | Columns | Role |
|---|---|---|---|---|
| blog_posts | blog_posts_author_idx | btree | `(author_id)` | Foreign key: joins and cascades |
| blog_posts | blog_posts_pkey | primary key | `(id)` | Integrity; lookups by id |
| blog_posts | blog_posts_published_idx | partial | `(published_at DESC) WHERE (status = 'published'::content_status)` | Public reads (published / approved rows) |
| blog_posts | blog_posts_reviewer_idx | btree | `(reviewer_id)` | Foreign key: joins and cascades |
| blog_posts | blog_posts_slug_key | unique | `(slug)` | Uniqueness rule; lookups |
| blog_posts | blog_posts_updated_idx | btree | `(updated_at DESC)` | List ordering |
| cities | cities_is_active_idx | btree | `(is_active)` | Low-selectivity filter: review with production statistics |
| cities | cities_pkey | primary key | `(id)` | Integrity; lookups by id |
| cities | cities_state_slug_unique | unique | `(state_id, slug)` | Uniqueness rule; lookups |
| contact_leads | contact_leads_created_idx | btree | `(created_at DESC)` | List ordering |
| contact_leads | contact_leads_dedup_key_key | unique | `(dedup_key)` | Uniqueness rule; lookups |
| contact_leads | contact_leads_package_idx | partial | `(package_id) WHERE (package_id IS NOT NULL)` | Foreign key: joins and cascades |
| contact_leads | contact_leads_photographer_created_idx | btree | `(photographer_id, created_at DESC)` | List ordering |
| contact_leads | contact_leads_pkey | primary key | `(id)` | Integrity; lookups by id |
| contact_leads | contact_leads_service_idx | partial | `(service_id) WHERE (service_id IS NOT NULL)` | Foreign key: joins and cascades |
| contact_messages | contact_messages_created_idx | btree | `(created_at DESC)` | List ordering |
| contact_messages | contact_messages_pkey | primary key | `(id)` | Integrity; lookups by id |
| homepage_banners | homepage_banners_is_active_idx | btree | `(is_active)` | Low-selectivity filter: review with production statistics |
| homepage_banners | homepage_banners_pkey | primary key | `(id)` | Integrity; lookups by id |
| homepage_banners | homepage_banners_sort_order_idx | btree | `(sort_order)` | List ordering |
| homepage_featured_items | homepage_featured_items_is_active_idx | btree | `(is_active)` | Low-selectivity filter: review with production statistics |
| homepage_featured_items | homepage_featured_items_photographer_id_idx | btree | `(photographer_id)` | Foreign key: joins and cascades |
| homepage_featured_items | homepage_featured_items_pkey | primary key | `(id)` | Integrity; lookups by id |
| homepage_featured_items | homepage_featured_items_sort_order_idx | btree | `(sort_order)` | List ordering |
| homepage_sections | homepage_sections_pkey | primary key | `(key)` | Integrity; lookups by id |
| landing_pages | landing_pages_brand_idx | btree | `(brand_id)` | Foreign key: joins and cascades |
| landing_pages | landing_pages_city_idx | btree | `(city_id)` | Foreign key: joins and cascades |
| landing_pages | landing_pages_model_idx | btree | `(model_id)` | Foreign key: joins and cascades |
| landing_pages | landing_pages_pkey | primary key | `(id)` | Integrity; lookups by id |
| landing_pages | landing_pages_service_idx | btree | `(service_id)` | Foreign key: joins and cascades |
| landing_pages | landing_pages_slug_key | unique | `(slug)` | Uniqueness rule; lookups |
| landing_pages | landing_pages_state_idx | btree | `(state_id)` | Foreign key: joins and cascades |
| landing_pages | landing_pages_updated_idx | btree | `(updated_at DESC)` | List ordering |
| package_images | package_images_pkey | primary key | `(id)` | Integrity; lookups by id |
| package_images | package_images_sort_order_idx | btree | `(package_id, sort_order)` | List ordering |
| package_rank | package_rank_pkey | primary key | `(package_id)` | Integrity; lookups by id |
| packages | packages_admin_list_idx | btree | `(((status = 'pending_review'::package_status)) DESC, updated_at DESC, id DESC)` | New (0057): admin list order |
| packages | packages_level_idx | btree | `(level)` | Low-selectivity filter: review with production statistics |
| packages | packages_offer_price_idx | btree | `(offer_price)` | Low-selectivity filter: review with production statistics |
| packages | packages_photographer_service_level_unique | unique | `(photographer_id, service_id, level)` | Uniqueness rule; lookups |
| packages | packages_pkey | primary key | `(id)` | Integrity; lookups by id |
| packages | packages_published_photographer_service_idx | partial | `(photographer_id, service_id) WHERE (status = 'published'::package_status)` | Public reads (published / approved rows) |
| packages | packages_published_service_price_idx | partial | `(service_id, offer_price) WHERE (status = 'published'::package_status)` | Public reads (published / approved rows) |
| packages | packages_service_id_idx | btree | `(service_id)` | Foreign key: joins and cascades |
| packages | packages_status_updated_idx | btree | `(status, updated_at DESC)` | List ordering |
| photographer_category_limits | photographer_category_limits_pkey | primary key | `(category)` | Integrity; lookups by id |
| photographer_phones | photographer_phones_model_id_idx | btree | `(model_id)` | Foreign key: joins and cascades |
| photographer_phones | photographer_phones_photographer_created_idx | btree | `(photographer_id, created_at)` | List ordering |
| photographer_phones | photographer_phones_photographer_model_unique | unique | `(photographer_id, model_id)` | Uniqueness rule; lookups |
| photographer_phones | photographer_phones_pkey | primary key | `(id)` | Integrity; lookups by id |
| photographer_services | photographer_services_photographer_service_unique | unique | `(photographer_id, service_id)` | Uniqueness rule; lookups |
| photographer_services | photographer_services_pkey | primary key | `(id)` | Integrity; lookups by id |
| photographer_services | photographer_services_service_id_idx | btree | `(service_id)` | Foreign key: joins and cascades |
| photographers | photographers_approved_city_idx | partial | `(city_id) WHERE (status = 'approved'::photographer_status)` | Public reads (published / approved rows) |
| photographers | photographers_approved_created_idx | partial | `(created_at DESC, id) WHERE (status = 'approved'::photographer_status)` | Public reads (published / approved rows) |
| photographers | photographers_approved_state_idx | partial | `(state_id) WHERE (status = 'approved'::photographer_status)` | Public reads (published / approved rows) |
| photographers | photographers_city_id_idx | btree | `(city_id)` | Foreign key: joins and cascades |
| photographers | photographers_pkey | primary key | `(id)` | Integrity; lookups by id |
| photographers | photographers_slug_unique | unique | `(slug)` | Uniqueness rule; lookups |
| photographers | photographers_state_id_idx | btree | `(state_id)` | Foreign key: joins and cascades |
| photographers | photographers_status_created_idx | btree | `(status, created_at DESC)` | List ordering |
| photographers | photographers_user_id_unique | unique | `(user_id)` | Uniqueness rule; lookups |
| portfolio_images | portfolio_images_pkey | primary key | `(id)` | Integrity; lookups by id |
| portfolio_images | portfolio_images_sort_order_idx | btree | `(segment_id, sort_order)` | List ordering |
| portfolio_images | portfolio_images_status_updated_id_idx | btree | `(status, updated_at DESC, id DESC)` | New (0057): admin list order |
| portfolio_images | portfolio_images_updated_idx | btree | `(updated_at DESC, id DESC)` | New (0057): admin list order |
| portfolio_segments | portfolio_segments_photographer_slug_unique | unique | `(photographer_id, slug)` | Uniqueness rule; lookups |
| portfolio_segments | portfolio_segments_pkey | primary key | `(id)` | Integrity; lookups by id |
| rank_queue | rank_queue_pkey | primary key | `(id)` | New (0058): queue table |
| ranking_rules | ranking_rules_pkey | primary key | `(key)` | Integrity; lookups by id |
| rate_limits | rate_limits_pkey | primary key | `(key)` | Integrity; lookups by id |
| service_reviews | service_reviews_approved_target_idx | partial | `(photographer_id, service_id, submitted_at DESC) WHERE (status = 'approved'::review_status)` | Public reads (published / approved rows) |
| service_reviews | service_reviews_one_live_per_reviewer | unique | `(reviewer_user_id, photographer_id, service_id, COALESCE(package_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE (status <> 'rejected'::review_status)` | Uniqueness rule; lookups |
| service_reviews | service_reviews_package_id_idx | btree | `(package_id)` | Foreign key: joins and cascades |
| service_reviews | service_reviews_photographer_service_idx | btree | `(photographer_id, service_id)` | Foreign key: joins and cascades |
| service_reviews | service_reviews_pkey | primary key | `(id)` | Integrity; lookups by id |
| service_reviews | service_reviews_reviewer_user_id_idx | btree | `(reviewer_user_id)` | Foreign key: joins and cascades |
| service_reviews | service_reviews_service_id_idx | btree | `(service_id)` | Foreign key: joins and cascades |
| service_reviews | service_reviews_status_submitted_idx | btree | `(status, submitted_at DESC)` | List ordering |
| service_reviews | service_reviews_submitted_idx | btree | `(submitted_at DESC, id DESC)` | New (0057): admin list order |
| services | services_pkey | primary key | `(id)` | Integrity; lookups by id |
| services | services_slug_unique | unique | `(slug)` | Uniqueness rule; lookups |
| services | services_status_idx | btree | `(status)` | Low-selectivity filter: review with production statistics |
| site_settings | site_settings_pkey | primary key | `(key)` | Integrity; lookups by id |
| smartphone_brands | smartphone_brands_pkey | primary key | `(id)` | Integrity; lookups by id |
| smartphone_brands | smartphone_brands_slug_unique | unique | `(slug)` | Uniqueness rule; lookups |
| smartphone_brands | smartphone_brands_status_idx | btree | `(status)` | Low-selectivity filter: review with production statistics |
| smartphone_models | smartphone_models_brand_slug_unique | unique | `(brand_id, slug)` | Uniqueness rule; lookups |
| smartphone_models | smartphone_models_pkey | primary key | `(id)` | Integrity; lookups by id |
| smartphone_models | smartphone_models_status_idx | btree | `(status)` | Low-selectivity filter: review with production statistics |
| sponsored_placements | sponsored_placements_photographer_idx | btree | `(photographer_id, ends_at)` | Foreign key: joins and cascades |
| sponsored_placements | sponsored_placements_pkey | primary key | `(id)` | Integrity; lookups by id |
| states | states_is_active_idx | btree | `(is_active)` | Low-selectivity filter: review with production statistics |
| states | states_pkey | primary key | `(id)` | Integrity; lookups by id |
| states | states_slug_unique | unique | `(slug)` | Uniqueness rule; lookups |
| team_members | team_members_order_idx | btree | `(sort_order, name)` | List ordering |
| team_members | team_members_pkey | primary key | `(id)` | Integrity; lookups by id |
