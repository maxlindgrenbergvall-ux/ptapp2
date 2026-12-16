-- Tester för v95: hemlig iCal-adress till användarens egen kalender.
\set ON_ERROR_STOP on

insert into auth.users (email, raw_user_meta_data, raw_app_meta_data) values
  ('klient-v95@test.se', '{"role":"client","full_name":"Kim K","health_data_consent":true}', '{}'),
  ('pt-v95@test.se', '{"role":"trainer","full_name":"Pia P","health_data_consent":true}', '{}');

select test.login('klient-v95@test.se');
insert into external_calendars (user_id, url) values (auth.uid(), 'https://calendar.google.com/calendar/ical/x/private-abc/basic.ics');
select test.eq((select count(*) from external_calendars), 1::bigint, 'klienten sparar och ser sin kalenderadress');
update external_calendars set url = 'https://p52-caldav.icloud.com/published/2/abc' where user_id = auth.uid();
select test.eq((select url from external_calendars), 'https://p52-caldav.icloud.com/published/2/abc', 'adressen kan bytas');
select test.fails($$update external_calendars set url = 'https://evil.example/x.ics'$$, 'okänd tjänst godtas inte');
select test.fails($$update external_calendars set url = 'http://calendar.google.com/x.ics'$$, 'bara https');
select test.fails($$insert into external_calendars (user_id, url) values ((select id from profiles where id <> auth.uid() limit 1), 'https://calendar.google.com/a')$$, 'kan inte spara åt någon annan');
select test.logout();

-- PT:n (och alla andra) ser aldrig klientens hemliga adress.
select test.login('pt-v95@test.se');
select test.eq((select count(*) from external_calendars), 0::bigint, 'PT ser inte klientens kalenderadress');
update external_calendars set url = 'https://calendar.google.com/hijack';
delete from external_calendars;
select test.logout();
select test.login('klient-v95@test.se');
select test.eq((select url from external_calendars), 'https://p52-caldav.icloud.com/published/2/abc', 'andra kan varken ändra eller ta bort adressen');
delete from external_calendars;
select test.eq((select count(*) from external_calendars), 0::bigint, 'ägaren kan koppla bort kalendern');
select test.logout();

set role anon;
select test.fails($$select * from external_calendars$$, 'anonyma når inte tabellen');
reset role;

-- Kontot raderas → adressen försvinner.
insert into external_calendars (user_id, url) select id, 'https://calendar.google.com/a' from auth.users where email = 'klient-v95@test.se';
delete from auth.users where email in ('klient-v95@test.se', 'pt-v95@test.se');
select test.eq((select count(*) from external_calendars), 0::bigint, 'adressen raderas med kontot');
