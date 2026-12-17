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
# Ordningen speglar produktionen:
#  1. grunden (init–v10), seed och de äldsta testerna,
#  2. därefter varje migrering från v11 i tur och ordning, direkt följd av sitt
#     test (supabase/tests/rls_vN.test.sql) om det finns. Så testas t.ex. övergången
#     för data som fanns före v11, och varje test ser databasen som den såg ut då.
#     Ett valfritt rls_vN_before.sql körs före migreringen (data att flytta).
#     Från v58 körs migreringarna i en enda transaktion (-1), som i Supabase.
# En ny migrering + test behöver alltså inte läggas till här.
version() { local b; b=$(basename "$1"); [[ "$b" =~ _v([0-9]+)_ ]] && echo "${BASH_REMATCH[1]}" || echo 0; }
notices() { sed 's/^psql:[^ ]* NOTICE:  /  /'; }
for f in supabase/migrations/*.sql; do if [ "$(version "$f")" -le 10 ]; then run -f "$f"; fi; done
run -f supabase/seed.sql
# Resultatrader till /dev/null; NOTICE (ok-rader) och fel går till stderr.
for t in supabase/tests/rls.test.sql $(for n in 2 3 4 5 6 7 8 9 10; do echo "supabase/tests/rls_v$n.test.sql"; done); do
  run -f "$t" 2>&1 >/dev/null | notices
done
tested=0
for f in supabase/migrations/*.sql; do
  n=$(version "$f")
  if [ "$n" -le 10 ]; then continue; fi
  if [ -f "supabase/tests/rls_v${n}_before.sql" ]; then run -f "supabase/tests/rls_v${n}_before.sql"; fi
  if [ "$n" -ge 58 ]; then run -1 -f "$f"; else run -f "$f"; fi
  if [ -f "supabase/tests/rls_v${n}.test.sql" ]; then
    run -f "supabase/tests/rls_v${n}.test.sql" 2>&1 >/dev/null | notices
    tested=$((tested + 1))
  fi
done
echo "  ($tested migreringar efter v10 testades var för sig)"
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
