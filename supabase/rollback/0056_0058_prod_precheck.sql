-- Read-only, one statement. Run before pushing 0056-0058:
--   npx supabase db query --linked -f supabase/rollback/0056_0058_prod_precheck.sql
-- Expected values (database built from migrations 0000-0055) are in PP_IN_DATABASE_FINAL_SIGNOFF.md.
select '01 server_version' as k, current_setting('server_version') as v
union all select '02 last_migration', (select max(version) from supabase_migrations.schema_migrations)
union all select '03 policy_count', count(*)::text from pg_policies where schemaname = 'public'
union all select '04 policy_md5', md5(string_agg(tablename || '|' || policyname || '|' || permissive || '|' || roles::text || '|' || cmd || '|' || coalesce(regexp_replace(qual, '\s+', ' ', 'g'), '-') || '|' || coalesce(regexp_replace(with_check, '\s+', ' ', 'g'), '-'), E'\n' order by tablename collate "C", policyname collate "C")) from pg_policies where schemaname = 'public'
union all select '05 not_owned_by_postgres', count(*)::text from (select relowner as o from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','v') union all select proowner from pg_proc where pronamespace = 'public'::regnamespace) x where pg_get_userbyid(o) <> 'postgres'
union all select '06 review_trigger', pg_get_triggerdef(oid) from pg_trigger where tgname = 'rank_on_reviews'
union all select '07 rank_function_config', proconfig::text from pg_proc where oid = 'public.refresh_package_rank()'::regprocedure
union all select '08 old_portfolio_index', coalesce((select indexdef from pg_indexes where indexname = 'portfolio_images_status_updated_idx'), 'MISSING')
union all select '09 new_index_names_already_present', count(*)::text from pg_indexes where indexname in ('packages_admin_list_idx','portfolio_images_updated_idx','portfolio_images_status_updated_id_idx','service_reviews_submitted_idx')
union all select '10 category_limit_rows', count(*) || ' rows, ' || count(max_services) || ' with a limit' from public.photographer_category_limits
union all select '11 anon_can_read_limits', has_table_privilege('anon', 'public.photographer_category_limits', 'select')::text
union all select '12 authenticated_can_read_photographers', has_table_privilege('authenticated', 'public.photographers', 'select')::text
union all select '13 size ' || c.relname, pg_size_pretty(pg_total_relation_size(c.oid)) || ', ~' || greatest(c.reltuples, 0)::bigint || ' rows' from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname in ('packages','portfolio_images','service_reviews','photographers','package_images')
union all select '14 transactions_older_than_1min', count(*)::text from pg_stat_activity where datname = current_database() and xact_start < now() - interval '1 minute'
union all select '15 pg_cron_installed', exists(select 1 from pg_extension where extname = 'pg_cron')::text
union all select '16 objects_0058_already_present', (count(*) filter (where p.proname in ('process_package_rank','queue_package_rank_trigger','my_photographer_reviews_page')) + (to_regclass('app_private.rank_queue') is not null)::int)::text from pg_proc p where p.pronamespace = 'public'::regnamespace
order by 1
