-- Tester för v85: vem bokade samtalet, pipelinens rörelser och mötesbotens läsfunktioner.
\set ON_ERROR_STOP on

insert into auth.users (email, raw_user_meta_data, raw_app_meta_data) values
  ('simon-v85@test.se', '{"role":"client","full_name":"Simon S","health_data_consent":true}', '{}'),
  ('max-v85@test.se', '{"role":"client","full_name":"Max M","health_data_consent":true}', '{}');
select admin_grant('simon-v85@test.se');
select admin_grant('max-v85@test.se');

select count(*) as outbox_before from slack_outbox \gset

-- Simon lägger in en lead, Max bokar samtalet.
select test.login('simon-v85@test.se');
insert into crm_leads (name, segment, city) values ('Vera V85', 'freelance', 'Lund') returning id as lead \gset
select test.logout();
select test.login('max-v85@test.se');
update crm_leads set status = 'meeting', meeting_at = now() + interval '1 day' where id = :'lead';
select test.logout();

select test.eq((select meeting_booked_by from crm_leads where id = :'lead'), test.uid('max-v85@test.se'), 'den som bokar samtalet sparas');
select test.eq((select count(*) from slack_outbox), :outbox_before::bigint, 'bokningen postas inte längre direkt i Slack');
select test.eq((select count(*) from crm_status_changes where lead_id = :'lead'), 2::bigint, 'ny lead + statusbyte loggas');
select test.eq((select from_status || '→' || to_status from crm_status_changes where lead_id = :'lead' and from_status is not null), 'new→meeting', 'från new till meeting');
select test.eq((select changed_by from crm_status_changes where lead_id = :'lead' and from_status is not null), test.uid('max-v85@test.se'), 'med vem som flyttade');

-- Samma status igen loggas inte; vunnen och förlorad räknas.
select test.login('simon-v85@test.se');
update crm_leads set status = 'meeting', city = 'Malmö' where id = :'lead';
select test.eq((select count(*) from crm_status_changes where lead_id = :'lead'), 2::bigint, 'oförändrad status loggas inte');
insert into crm_leads (name, segment) values ('Förlorad F', 'freelance') returning id as lost \gset
update crm_leads set status = 'not_relevant' where id = :'lost';
update crm_leads set status = 'customer' where id = :'lead';
insert into crm_activities (lead_id, kind) values (:'lead', 'call_held'), (:'lead', 'dm_sent');
select test.fails($$insert into crm_status_changes (lead_id, to_status) values (gen_random_uuid(), 'new')$$, 'loggen går inte att skriva i direkt');
select test.eq((select count(*) >= 3 from crm_status_changes), true, 'admin kan läsa loggen');
select test.fails($$select slack_crm_meetings(now(), now() + interval '2 days')$$, 'admin kan inte anropa serverfunktionerna');
select test.logout();

set role service_role;
select slack_crm_meetings(now(), now() + interval '2 days') as m \gset
select test.eq((select count(*) from jsonb_array_elements(:'m'::jsonb) e where e ->> 'name' = 'Vera V85'), 1::bigint, 'samtalet finns med');
select test.eq((select e ->> 'owner_email' from jsonb_array_elements(:'m'::jsonb) e where e ->> 'name' = 'Vera V85'), 'max-v85@test.se', 'med e-post till den som bokade');
select test.eq((select e ->> 'owner_name' from jsonb_array_elements(:'m'::jsonb) e where e ->> 'name' = 'Vera V85'), 'Max M', 'och namnet');
select test.eq(jsonb_array_length(slack_crm_meetings(now() + interval '3 days', now() + interval '4 days')), 0, 'bara samtal i perioden');
select slack_pipeline_summary(now() - interval '1 hour', now() + interval '1 hour') as p \gset
select test.eq((:'p'::jsonb ->> 'new_leads')::int >= 2, true, 'nya leads räknas');
select test.eq((:'p'::jsonb ->> 'won')::int >= 1, true, 'vunna räknas');
select test.eq((:'p'::jsonb ->> 'lost')::int >= 1, true, 'förlorade räknas');
select test.eq((:'p'::jsonb ->> 'calls_held')::int >= 1, true, 'genomförda samtal räknas');
select test.eq((select count(*) > 0 from jsonb_array_elements(:'p'::jsonb -> 'moves') m where m ->> 'from' = 'new' and m ->> 'to' = 'meeting'), true, 'förflyttningar per steg');
select test.eq((slack_pipeline_summary(now() + interval '1 day', now() + interval '2 days') ->> 'new_leads')::int, 0, 'bara perioden räknas');
reset role;
