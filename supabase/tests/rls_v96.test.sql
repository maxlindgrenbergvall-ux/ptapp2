-- Tester för v96: felrapporter (client_errors). Bara servern skriver, bara admin läser,
-- och tabellen själv stoppar sådant som ser ut som personuppgifter i sökvägen.
\set ON_ERROR_STOP on

insert into auth.users (email, raw_user_meta_data, raw_app_meta_data) values
  ('admin-v96@test.se', '{"role":"client","full_name":"Ada A","health_data_consent":true}', '{}'),
  ('klient-v96@test.se', '{"role":"client","full_name":"Kim K","health_data_consent":true}', '{}');
select admin_grant('admin-v96@test.se');

-- Servern (service role) skriver.
set role service_role;
insert into client_errors (fingerprint, kind, message, digest, path, release, platform, browser) values
  ('0123456789abcdef0123456789abcdef', 'render', 'TypeError: x is undefined', '123abc', '/klient/pass/:id', 'a1b2c3d', 'ios', 'App (iOS)'),
  ('0123456789abcdef0123456789abcdef', 'render', 'TypeError: x is undefined', null, '/klient/pass/:id', null, 'web', 'Chrome');
select test.fails($$insert into client_errors (fingerprint, kind, message, path, platform) values ('0123456789abcdef', 'error', 'x', '/klient?mail=a', 'web')$$, 'frågesträng i sökvägen nekas');
select test.fails($$insert into client_errors (fingerprint, kind, message, path, platform) values ('0123456789abcdef', 'error', 'x', '/ref/a@b.se', 'web')$$, 'e-post i sökvägen nekas');
select test.fails($$insert into client_errors (fingerprint, kind, message, path, platform) values ('0123456789abcdef', 'error', 'x', 'https://evil', 'web')$$, 'hela adresser nekas');
select test.fails($$insert into client_errors (fingerprint, kind, message, path, platform) values ('NOT-HEX', 'error', 'x', '/', 'web')$$, 'ogiltigt fingeravtryck nekas');
select test.fails($$insert into client_errors (fingerprint, kind, message, path, platform) values ('0123456789abcdef', 'crash', 'x', '/', 'web')$$, 'okänd typ nekas');
select test.fails($$insert into client_errors (fingerprint, kind, message, path, platform) values ('0123456789abcdef', 'error', repeat('x', 301), '/', 'web')$$, 'för långt meddelande nekas');
select test.fails($$insert into client_errors (fingerprint, kind, message, path, platform) values ('0123456789abcdef', 'error', 'x', '/', 'windows')$$, 'okänd plattform nekas');
reset role;

select test.login('admin-v96@test.se');
select test.eq((select count(*) from client_errors), 2::bigint, 'admin läser felen');
select test.fails($$insert into client_errors (fingerprint, kind, message, path, platform) values ('0123456789abcdef', 'error', 'x', '/', 'web')$$, 'admin skriver inte direkt (bara servern)');
select test.fails($$delete from client_errors$$, 'admin raderar inte direkt (servern städar)');
select test.logout();

select test.login('klient-v96@test.se');
select test.eq((select count(*) from client_errors), 0::bigint, 'klient ser inga fel');
select test.fails($$insert into client_errors (fingerprint, kind, message, path, platform) values ('0123456789abcdef', 'error', 'x', '/', 'web')$$, 'klient kan inte skriva');
select test.logout();

set role anon;
select test.fails($$select * from client_errors$$, 'anon når inte tabellen');
select test.fails($$insert into client_errors (fingerprint, kind, message, path, platform) values ('0123456789abcdef', 'error', 'x', '/', 'web')$$, 'anon kan inte skriva');
reset role;

\echo 'v96 klar'
