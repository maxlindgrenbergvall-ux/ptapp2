#!/usr/bin/env bash
# Kör migrationen + RLS-testerna mot en lokal Postgres (inte Supabase).
# Användning: PGHOST=/tmp PGPORT=5433 PGUSER=postgres scripts/test-db.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${TEST_DB:-coavira_test}"

dropdb --if-exists "$DB"
createdb "$DB"
run() { psql -X -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
run -f supabase/tests/supabase_stub.sql 2>/dev/null  # varnar om wal_level (realtid), ofarligt
# v11 körs först efter de äldre testerna, så att övergången för befintlig data
# (pass och kostplaner från före betalningen) testas som i produktion.
for f in supabase/migrations/*.sql; do case "$f" in *_v11_*|*_v12_*|*_v13_*|*_v14_*|*_v15_*|*_v16_*|*_v17_*|*_v18_*|*_v19_*|*_v20_*|*_v21_*|*_v22_*|*_v23_*|*_v24_*|*_v25_*|*_v26_*|*_v27_*|*_v28_*|*_v29_*|*_v30_*|*_v31_*|*_v32_*|*_v34_*|*_v36_*|*_v43_*|*_v44_*|*_v47_*|*_v49_*|*_v50_*|*_v51_*|*_v52_*|*_v53_*|*_v54_*|*_v55_*|*_v58_*|*_v59_*|*_v60_*|*_v64_*|*_v65_*|*_v75_*|*_v76_*|*_v81_*|*_v82_*|*_v83_*|*_v84_*|*_v85_*|*_v87_*|*_v89_*|*_v90_*|*_v95_*) ;; *) run -f "$f" ;; esac; done
run -f supabase/seed.sql
# Resultatrader till /dev/null; NOTICE (ok-rader) och fel går till stderr.
for t in supabase/tests/rls.test.sql supabase/tests/rls_v2.test.sql supabase/tests/rls_v3.test.sql supabase/tests/rls_v4.test.sql supabase/tests/rls_v5.test.sql supabase/tests/rls_v6.test.sql supabase/tests/rls_v7.test.sql supabase/tests/rls_v8.test.sql supabase/tests/rls_v9.test.sql supabase/tests/rls_v10.test.sql; do
  run -f "$t" 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
done
run -f supabase/migrations/20261024000000_v11_services_purchases_nutrition.sql
run -f supabase/tests/rls_v11.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261025000000_v12_multi_pt_interests.sql
run -f supabase/tests/rls_v12.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261026000000_v13_own_workouts_verify_avatar.sql
run -f supabase/tests/rls_v13.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261027000000_v14_fixes_rules.sql
run -f supabase/tests/rls_v14.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261028000000_v15_push_tokens.sql
run -f supabase/tests/rls_v15.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261029000000_v16_cart_boost.sql
run -f supabase/tests/rls_v16.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261030000000_v17_quantity_service_fee.sql
run -f supabase/tests/rls_v17.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261031000000_v18_plus_referrals.sql
run -f supabase/tests/rls_v18.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261101000000_v19_custom_exercises_pt_invites.sql
run -f supabase/tests/rls_v19.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261102000000_v20_launch_account_deletion.sql
run -f supabase/tests/rls_v20.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261103000000_v21_store_purchases.sql
run -f supabase/tests/rls_v21.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261104000000_v22_stripe_connect.sql
run -f supabase/tests/rls_v22.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261105000000_v23_security_hardening.sql
run -f supabase/tests/rls_v23.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261106000000_v24_training_recipes.sql
run -f supabase/tests/rls_v24.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261107000000_v25_recipe_import_favorites.sql
run -f supabase/tests/rls_v25.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261108000000_v26_recipe_library.sql
run -f supabase/tests/rls_v26.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261109000000_v27_recipe_photos.sql
run -f supabase/tests/rls_v27.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261110000000_v28_recipe_photos.sql
run -f supabase/tests/rls_v28.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261111000000_v29_moderation_mealprep_templates.sql
run -f supabase/tests/rls_v29.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261112000000_v30_client_goals.sql
run -f supabase/tests/rls_v30.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261113000000_v31_onboarding_roles.sql
run -f supabase/tests/rls_v31.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261114000000_v32_training_activity.sql
run -f supabase/tests/rls_v32.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261115000000_v34_user_agreement_marketing.sql
run -f supabase/tests/rls_v34.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261116000000_v36_marketing_prompt.sql
run -f supabase/tests/rls_v36.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261117000000_v43_splits_exercises.sql
run -f supabase/tests/rls_v43.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261118000000_v44_security_hardening.sql
run -f supabase/tests/rls_v44.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261119000000_v47_crm_leads.sql
run -f supabase/tests/rls_v47.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261120000000_v49_crm_instagram.sql
run -f supabase/tests/rls_v49.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261121000000_v50_crm_prospecting.sql
run -f supabase/tests/rls_v50.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261122000000_v51_trainer_links.sql
run -f supabase/tests/rls_v51.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/tests/rls_v52_before.sql
run -f supabase/migrations/20261123000000_v52_remove_strava.sql
run -f supabase/tests/rls_v52.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261124000000_v53_crm_conversion.sql
run -f supabase/tests/rls_v53.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261125000000_v54_crm_enrichment.sql
run -f supabase/tests/rls_v54.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -f supabase/migrations/20261126000000_v55_crm_approval.sql
run -f supabase/tests/rls_v55.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -1 -f supabase/migrations/20261127000000_v58_i18n_training_modes.sql
run -f supabase/tests/rls_v58.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -1 -f supabase/migrations/20261128000000_v59_pt_assign_split.sql
run -f supabase/tests/rls_v59.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -1 -f supabase/migrations/20261129000000_v60_exercise_guides.sql
run -f supabase/tests/rls_v60.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -1 -f supabase/migrations/20261130000000_v64_chat_media_guard.sql
run -f supabase/tests/rls_v64.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -1 -f supabase/migrations/20261201000000_v65_community_rules_suspension.sql
run -f supabase/tests/rls_v65.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -1 -f supabase/migrations/20261202000000_v75_wellness.sql
run -f supabase/tests/rls_v75.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -1 -f supabase/migrations/20261203000000_v76_pt_self_signup.sql
run -f supabase/tests/rls_v76.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -1 -f supabase/migrations/20261204000000_v81_activation_wellness_verification.sql
run -f supabase/tests/rls_v81.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -1 -f supabase/migrations/20261205000000_v82_admin_analytics.sql
run -f supabase/tests/rls_v82.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -1 -f supabase/migrations/20261206000000_v83_slack_bots.sql
run -f supabase/tests/rls_v83.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -1 -f supabase/migrations/20261207000000_v84_analytics_cleanup.sql
run -f supabase/tests/rls_v84.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -1 -f supabase/migrations/20261208000000_v85_slack_reports.sql
run -f supabase/tests/rls_v85.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -1 -f supabase/migrations/20261209000000_v87_budget.sql
run -f supabase/tests/rls_v87.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -1 -f supabase/migrations/20261210000000_v89_goal_extra_burn.sql
run -f supabase/tests/rls_v89.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -1 -f supabase/migrations/20261211000000_v90_crm_email_sent_authors.sql
run -f supabase/tests/rls_v90.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
run -1 -f supabase/migrations/20261216000000_v95_external_calendar.sql
run -f supabase/tests/rls_v95.test.sql 2>&1 >/dev/null | sed 's/^psql:[^ ]* NOTICE:  /  /'
[ -n "${KEEP_DB:-}" ] || dropdb "$DB"

# Migreringstest: data från v1–v3 ska flyttas korrekt av v4.
dropdb --if-exists "${DB}_mig"
createdb "${DB}_mig"
m() { psql -X -q -v ON_ERROR_STOP=1 -d "${DB}_mig" "$@"; }
m -f supabase/tests/supabase_stub.sql 2>/dev/null
for f in supabase/migrations/*.sql; do
  case "$f" in *_v4_calendar.sql) m -f supabase/tests/migrate_v4.test.sql ;; esac
  m -f "$f"
done
m -v after=1 -f supabase/tests/migrate_v4.test.sql 2>&1 | sed 's/^psql:[^ ]* //'
dropdb "${DB}_mig"
