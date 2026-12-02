-- Tester för v83: Slackkön (nya PT:er, aktiveringar, bokade möten) och säkerhetskörningarna.
\set ON_ERROR_STOP on

insert into auth.users (email, raw_user_meta_data, raw_app_meta_data) values
  ('v83-admin@test.se', '{"role":"client","full_name":"Ada Admin","health_data_consent":true}', '{}');
select admin_grant('v83-admin@test.se');

-- En lead som vi bearbetat, med ett bokat samtal.
select test.login('v83-admin@test.se');
insert into crm_leads (name, email, segment, city, instagram, gym) values ('Lina Lead', 'Lina@Lead.se', 'freelance', 'Malmö', 'lina.pt', 'Gymmet') returning id as lead \gset
update crm_leads set status = 'meeting', meeting_at = now() + interval '1 day' where id = :'lead';
select test.eq((select count(*) from slack_outbox where kind = 'meeting_booked'), 1::bigint, 'bokat samtal hamnar i Slackkön');
select test.eq((select payload ->> 'name' from slack_outbox where kind = 'meeting_booked'), 'Lina Lead', 'med leadens namn');
select test.eq((select payload ->> 'booked_by' from slack_outbox where kind = 'meeting_booked'), 'Ada Admin', 'och vem som bokade');
update crm_leads set gym = 'Annat gym' where id = :'lead';
select test.eq((select count(*) from slack_outbox where kind = 'meeting_booked'), 1::bigint, 'andra ändringar annonseras inte igen');
update crm_leads set meeting_at = now() + interval '2 days' where id = :'lead';
select test.eq((select count(*) from slack_outbox where kind = 'meeting_booked'), 2::bigint, 'ny tid annonseras');
select test.eq((select (payload ->> 'rescheduled')::boolean from slack_outbox where kind = 'meeting_booked' order by created_at desc, (payload ->> 'start') desc limit 1), true, 'som ombokning');
update crm_leads set meeting_at = now() - interval '1 day' where id = :'lead';
select test.eq((select count(*) from slack_outbox where kind = 'meeting_booked'), 2::bigint, 'tid bakåt i tiden annonseras inte');
select test.fails($$insert into slack_outbox (bot, kind, dedupe_key) values ('dev', 'x', 'x')$$, 'admin kan inte skriva i kön direkt');
select test.fails($$select slack_enqueue('dev', 'x', 'x', '{}')$$, 'eller via funktionen');
select test.logout();

-- Leaden skapar PT-konto (e-posten matchar oavsett skiftläge).
insert into auth.users (email, raw_user_meta_data, raw_app_meta_data) values
  ('lina@lead.se', '{"role":"trainer","full_name":"Lina Lindqvist"}', '{"role":"trainer"}'),
  ('v83-okand@test.se', '{"role":"trainer","full_name":"Okänd PT"}', '{"role":"trainer"}');
select test.eq((select (payload ->> 'from_crm')::boolean from slack_outbox where dedupe_key = 'pt_signup:' || test.uid('lina@lead.se')), true, 'PT från CRM:et annonseras');
select test.eq((select payload ->> 'name' || '|' || (payload ->> 'instagram') from slack_outbox where dedupe_key = 'pt_signup:' || test.uid('lina@lead.se')),
  'Lina Lindqvist|lina.pt', 'med namn och Instagram från CRM:et');
select test.eq((select status::text || ':' || (converted_user_id = test.uid('lina@lead.se')) from crm_leads where id = :'lead'), 'customer:true',
  'leaden markeras som konverterad direkt');
select test.eq((select count(*) from crm_activities where lead_id = :'lead' and kind = 'converted'), 1::bigint, 'med en aktivitet i tidslinjen');
select test.eq((select (payload ->> 'from_crm')::boolean from slack_outbox where dedupe_key = 'pt_signup:' || test.uid('v83-okand@test.se')), false, 'okänd PT annonseras också, utan CRM');
select test.eq((select count(*) from slack_outbox where kind = 'pt_signup'), 2::bigint, 'en händelse per konto');

-- Aktivering (Stripe + paket).
select set_config('coavira.system', 'on', false);
update trainers set certifications = array['PT-certifikat'], price_per_session = 700, bio = repeat('Erfaren PT. ', 6), specialties = '{styrkelyft}', avatar_url = 'https://cdn.test/l.jpg'
where id = test.uid('lina@lead.se');
select set_config('coavira.system', '', false);
insert into trainer_services (trainer_id, kind, title, sessions, price_sek) values (test.uid('lina@lead.se'), 'package', 'Fem pass', 5, 3000);
insert into trainer_payout_accounts (trainer_id, stripe_account_id, details_submitted, charges_enabled) values (test.uid('lina@lead.se'), 'acct_v83lina0001', true, true);
select set_config('coavira.system', 'on', false);
update trainers set stripe_onboarding_complete = true where id = test.uid('lina@lead.se');
select set_config('coavira.system', '', false);
select test.eq((select is_pt_activated from trainers where id = test.uid('lina@lead.se')), true, 'PT:n är aktiverad');
select test.eq((select (payload ->> 'from_crm')::boolean from slack_outbox where kind = 'pt_activated'), true, 'aktiveringen annonseras');
update trainer_services set active = false where trainer_id = test.uid('lina@lead.se');
update trainer_services set active = true where trainer_id = test.uid('lina@lead.se');
select test.eq((select count(*) from slack_outbox where kind = 'pt_activated'), 1::bigint, 'bara första aktiveringen annonseras');

-- Andra användare ser ingenting.
select test.login('lina@lead.se');
select test.eq((select count(*) from slack_outbox), 0::bigint, 'PT:er ser inte Slackkön');
select test.eq((select count(*) from security_check_runs), 0::bigint, 'eller säkerhetskörningarna');
select test.fails('select admin_security_status()', 'eller statusen');
select test.fails($$select record_security_check('pass', '[]', 'abc', null)$$, 'och kan inte rapportera');
select test.logout();

-- ---------------------------------------------- säkerhetskontroller ---
select test.login('v83-admin@test.se');
select test.eq(admin_security_status(), null::jsonb, 'ingen körning än');
select test.logout();
set role service_role;
select test.eq(record_security_check('pass', '[{"name":"npm audit","status":"pass"}]', 'aaa', 'https://github.com/x/actions/runs/1'), null, 'första körningen');
select test.eq(record_security_check('fail', '[{"name":"npm audit","status":"fail","detail":"1 high"}]', 'bbb', null), 'pass', 'föregående status returneras');
select test.eq(record_security_check('fail', '[]', 'ccc', null), 'fail', 'fortfarande rött');
reset role;
select test.fails($$insert into security_check_runs (status) values ('kanske')$$, 'okänd status stoppas');
select test.fails($$insert into security_check_runs (status, run_url) values ('pass', 'javascript:alert(1)')$$, 'länken måste vara https');
select test.login('v83-admin@test.se');
select test.eq(admin_security_status() ->> 'status', 'fail', 'admin ser att det är rött');
select test.eq((admin_security_status() ->> 'failing_since')::timestamptz = (select min(created_at) from security_check_runs where commit_sha = 'bbb'), true,
  'sedan första misslyckade körningen');
select test.logout();
set role service_role;
select test.eq(record_security_check('pass', '[]', 'ddd', null), 'fail', 'grönt igen');
reset role;
select test.login('v83-admin@test.se');
select test.eq(admin_security_status() ->> 'failing_since', null, 'ingen varning när det är grönt');
select test.logout();
