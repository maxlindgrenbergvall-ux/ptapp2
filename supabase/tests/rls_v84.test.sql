-- Tester för v84: testköp och 0-kronorsposter räknas inte i statistiken.
\set ON_ERROR_STOP on

insert into auth.users (email, raw_user_meta_data, raw_app_meta_data) values
  ('v84-pt@test.se', '{"full_name":"Pelle PT"}', '{"role":"trainer"}'),
  ('v84-pt2@test.se', '{"full_name":"Paula PT"}', '{"role":"trainer"}');
insert into auth.users (email, raw_user_meta_data) values
  ('v84-riktig@test.se', '{"role":"client","full_name":"Rita Riktig","health_data_consent":true}'),
  ('v84-test@test.se', '{"role":"client","full_name":"Tor Test","health_data_consent":true}'),
  ('v84-legacy@test.se', '{"role":"client","full_name":"Leo Legacy","health_data_consent":true}'),
  ('v84-admin@test.se', '{"role":"client","full_name":"Ada Admin","health_data_consent":true}');
insert into app_admins (user_id) values (test.uid('v84-admin@test.se'));

select test.login('v84-admin@test.se');
select get_admin_crm_analytics(30) as before \gset
select test.logout();

-- Riktigt köp (livesession), testköp (cs_test_) och en legacy-post (0 kr, före v11).
select gen_random_uuid() as live \gset
select gen_random_uuid() as tst \gset
insert into purchases (checkout_id, client_id, trainer_id, kind, title, sessions, price_sek) values
  (:'live', test.uid('v84-riktig@test.se'), test.uid('v84-pt@test.se'), 'package', 'Fem pass', 5, 1000),
  (:'tst', test.uid('v84-test@test.se'), test.uid('v84-pt2@test.se'), 'single', 'Ett pass', 1, 500);
insert into purchases (checkout_id, client_id, trainer_id, kind, title, sessions, price_sek, status, paid_at) values
  (gen_random_uuid(), test.uid('v84-legacy@test.se'), test.uid('v84-pt2@test.se'), 'legacy', 'Tidigare pass', 3, 0, 'paid', now());
select mark_checkout_paid(:'live', 'cs_live_a1', 'pi_live', null);
select mark_checkout_paid(:'tst', 'cs_test_b2', 'pi_test', null);

select test.eq((select environment from revenue_events where external_id = 'checkout:' || :'live'), 'PRODUCTION', 'riktigt köp är en riktig intäkt');
select test.eq((select environment from revenue_events where external_id = 'checkout:' || :'tst'), 'SANDBOX', 'testköp blir SANDBOX');
select test.eq(v84_is_test_session(null), false, 'köp utan session räknas som riktiga');
select test.eq(v84_is_test_session('cs_testx'), false, 'bara prefixet cs_test_');

-- Testköp och Plus/Boost i testläge.
insert into plus_purchases (user_id, days, price_sek, stripe_session_id) values (test.uid('v84-test@test.se'), 30, 49, 'cs_test_plus') returning id as plus_id \gset
update plus_purchases set status = 'paid', paid_at = now() where id = :'plus_id';
select test.eq((select environment from revenue_events where external_id = 'plus:' || :'plus_id'), 'SANDBOX', 'Plus i testläge blir SANDBOX');

select test.login('v84-admin@test.se');
select get_admin_crm_analytics(30) as a \gset
select test.eq((:'a'::jsonb #>> '{kpis,clients,paying_pt}')::int - (:'before'::jsonb #>> '{kpis,clients,paying_pt}')::int, 1, 'bara det riktiga köpet ger en betalande klient');
select test.eq((:'a'::jsonb #>> '{traffic,funnel,booked_pt}')::int - (:'before'::jsonb #>> '{traffic,funnel,booked_pt}')::int, 1, 'tratten: bara riktiga bokningar');
select test.eq((:'a'::jsonb #>> '{kpis,pts,selling}')::int - (:'before'::jsonb #>> '{kpis,pts,selling}')::int, 1, 'en PT har sålt på riktigt');
select test.eq((:'a'::jsonb #>> '{economy,month,stripe,net}')::numeric - (:'before'::jsonb #>> '{economy,month,stripe,net}')::numeric,
  (select net_sek from revenue_events where external_id = 'checkout:' || :'live'), 'intäkten räknar bara det riktiga köpet');
select test.eq((:'a'::jsonb #> '{traffic,totals}') ? 'last_view_at', true, 'senaste besöket finns med');
select test.logout();
