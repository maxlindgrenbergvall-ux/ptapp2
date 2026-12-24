-- Tester för v100: väntelistan. Bara servern skriver, bara admin läser/raderar,
-- och gratismånaden löses in en gång för rätt, bekräftad adress.
\set ON_ERROR_STOP on

insert into auth.users (email, raw_user_meta_data, raw_app_meta_data) values
  ('admin-v100@test.se', '{"role":"client","full_name":"Ada A","health_data_consent":true}', '{}'),
  ('Lista-v100@test.se', '{"role":"client","full_name":"Lisa L","health_data_consent":true}', '{}'),
  ('utan-v100@test.se', '{"role":"client","full_name":"Uno U","health_data_consent":true}', '{}'),
  ('gammal-v100@test.se', '{"role":"client","full_name":"Gun G","health_data_consent":true}', '{}');
insert into auth.users (email, email_confirmed_at, raw_user_meta_data, raw_app_meta_data) values
  ('obekraftad-v100@test.se', null, '{"role":"client","full_name":"Olle O","health_data_consent":true}', '{}');
select admin_grant('admin-v100@test.se');
update profiles set onboarding_completed = true where id = (select id from auth.users where email = 'gammal-v100@test.se');

set role service_role;
insert into waitlist (email, utm_source) values ('lista-v100@test.se', 'instagram'), ('obekraftad-v100@test.se', null), ('gammal-v100@test.se', null), ('vantar-v100@test.se', null);
select test.fails($$insert into waitlist (email) values ('lista-v100@test.se')$$, 'samma adress bara en gång');
select test.fails($$insert into waitlist (email) values ('Stor-v100@test.se')$$, 'versaler nekas (servern gör om till gemener)');
select test.fails($$insert into waitlist (email) values ('inte en adress')$$, 'ogiltig adress nekas');
select test.fails($$insert into waitlist (email) values ('=cmd@test.se')$$, 'adress som kan bli en formel nekas');
reset role;

create function pg_temp.plus(p_email text) returns numeric language sql as $$
  select round(extract(epoch from p.coavira_plus_until - now()) / 86400) from profiles p join auth.users u on u.id = p.id where u.email = p_email $$;
select test.eq(pg_temp.plus('gammal-v100@test.se'), 30::numeric, 'befintligt konto får månaden direkt');
select test.eq(pg_temp.plus('Lista-v100@test.se'), null::numeric, 'inget Plus innan introt är klart');

update profiles set onboarding_completed = true where id in (select id from auth.users where email like '%v100@test.se');
select test.eq(pg_temp.plus('Lista-v100@test.se'), 30::numeric, 'introt klart → 30 dagar Plus (oavsett versaler)');
select test.eq(pg_temp.plus('utan-v100@test.se'), null::numeric, 'inte på listan → inget Plus');
select test.eq(pg_temp.plus('obekraftad-v100@test.se'), null::numeric, 'obekräftad adress → inget Plus');
update profiles set onboarding_completed = false where id = (select id from auth.users where email = 'Lista-v100@test.se');
update profiles set onboarding_completed = true where id = (select id from auth.users where email = 'Lista-v100@test.se');
select test.eq(pg_temp.plus('Lista-v100@test.se'), 30::numeric, 'löses bara in en gång');

select test.login('utan-v100@test.se');
select test.eq((select count(*) from waitlist), 0::bigint, 'klient ser inte listan');
select test.fails($$insert into waitlist (email) values ('x-v100@test.se')$$, 'klient kan inte skriva');
select test.fails($$update waitlist set plus_days = 366$$, 'klient kan inte ändra');
select test.fails($$select claim_waitlist_plus(auth.uid())$$, 'klient kan inte lösa in själv');
select test.logout();
set role anon;
select test.fails($$select * from waitlist$$, 'anon når inte listan');
select test.fails($$insert into waitlist (email) values ('x-v100@test.se')$$, 'anon kan inte skriva');
reset role;

select test.login('admin-v100@test.se');
select test.eq((select count(*) from waitlist), 4::bigint, 'admin läser listan');
select test.fails($$update waitlist set plus_days = 366$$, 'admin ändrar inte rader');
delete from waitlist where email = 'vantar-v100@test.se';
select test.eq((select count(*) from waitlist), 3::bigint, 'admin kan ta bort en adress');
select test.logout();

delete from auth.users where email = 'Lista-v100@test.se';
select test.eq((select count(*) from waitlist where email = 'lista-v100@test.se'), 0::bigint, 'raderat konto → borta från listan');

\echo 'v100 klar'
