-- Tester för v87: budgetmätarens kostnadslogg och månadssummor.
\set ON_ERROR_STOP on

insert into auth.users (email, raw_user_meta_data, raw_app_meta_data) values
  ('admin-v87@test.se', '{"role":"client","full_name":"Ada A","health_data_consent":true}', '{}'),
  ('klient-v87@test.se', '{"role":"client","full_name":"Kim K","health_data_consent":true}', '{}');
select admin_grant('admin-v87@test.se');

-- Intäkter 2027 (service role, som webhookarna): Stripe inkl. moms, RevenueCat utan,
-- en återbetald och en sandlåda som inte ska räknas. Gränsfall vid nyår i svensk tid.
set role service_role;
insert into revenue_events (provider, external_id, kind, event_type, store, gross_sek, net_sek, vat_sek, occurred_at) values
  ('stripe', 'v87:a', 'plus', 'ONE_TIME', 'STRIPE', 125, 125, 25, '2027-03-10T12:00:00Z'),
  ('revenuecat', 'v87:b', 'plus', 'RENEWAL', 'APP_STORE', 99, 70, 0, '2027-03-20T12:00:00Z'),
  ('stripe', 'v87:c', 'boost', 'ONE_TIME', 'STRIPE', 500, 500, 100, '2027-03-21T12:00:00Z'),
  ('revenuecat', 'v87:d', 'plus', 'RENEWAL', 'APP_STORE', 99, 70, 0, '2027-03-22T12:00:00Z'),
  ('revenuecat', 'v87:e', 'plus', 'RENEWAL', 'APP_STORE', 99, 70, 0, '2026-12-31T23:30:00Z');
update revenue_events set refunded_at = now() where external_id = 'v87:c';
update revenue_events set environment = 'SANDBOX' where external_id = 'v87:d';
reset role;

select test.login('admin-v87@test.se');
insert into crm_costs (spent_on, category, amount_sek, note) values
  ('2027-03-01', 'fixed', 15000, 'Drift'),
  ('2027-03-15', 'marketing', 2500.50, 'Kampanj'),
  ('2026-12-30', 'other', 999, 'Fjolåret');
select test.eq((select count(*) from crm_budget_months(2027)), 12::bigint, 'tolv månader');
select test.eq((select revenue from crm_budget_months(2027) where month = 3), 170.00::numeric, 'mars: exkl. moms, utan återbetalt och sandlåda');
select test.eq((select revenue from crm_budget_months(2027) where month = 1), 70.00::numeric, 'nyårsnatt räknas till januari (svensk tid)');
select test.eq((select costs from crm_budget_months(2027) where month = 3), 17500.50::numeric, 'mars: loggade kostnader');
select test.eq((select sum(costs) from crm_budget_months(2027)), 17500.50::numeric, 'fjolårets kostnad räknas inte');
select test.fails($$insert into crm_costs (spent_on, category, amount_sek) values ('2027-01-01', 'fixed', 0)$$, 'belopp måste vara positivt');
select test.fails($$insert into crm_costs (spent_on, category, amount_sek) values ('2027-01-01', 'lyx', 10)$$, 'okänd kategori nekas');
select test.fails($$update crm_costs set amount_sek = 1$$, 'kostnader ändras inte i efterhand (radera och lägg in igen)');
delete from crm_costs where note = 'Fjolåret';
select test.eq((select count(*) from crm_costs), 2::bigint, 'admin kan radera');
select test.fails($$select crm_budget_months(1999)$$, 'orimligt år nekas');
select test.logout();

select test.login('klient-v87@test.se');
select test.eq((select count(*) from crm_costs), 0::bigint, 'klient ser inga kostnader');
select test.fails($$insert into crm_costs (spent_on, category, amount_sek) values ('2027-01-01', 'fixed', 10)$$, 'klient kan inte logga kostnader');
select test.fails($$select crm_budget_months(2027)$$, 'klient kan inte läsa budgeten');
select test.logout();

set role anon;
select test.fails($$select * from crm_costs$$, 'anon når inte tabellen');
select test.fails($$select crm_budget_months(2027)$$, 'anon når inte funktionen');
reset role;

\echo 'v87 klar'
