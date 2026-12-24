-- Tester för v101: chattbilder, chattens filer per PT, väntelistan en gång per konto, omdömen och meddelandetider.
\set ON_ERROR_STOP on

insert into auth.users (email, email_confirmed_at, raw_user_meta_data, raw_app_meta_data) values
  ('v101-pt1@test.se', now(), '{"role":"trainer","full_name":"Petra Ett"}', '{"role":"trainer"}'),
  ('v101-pt2@test.se', now(), '{"role":"trainer","full_name":"Pontus Tva"}', '{"role":"trainer"}'),
  ('v101-klient@test.se', now(), '{"role":"client","full_name":"Klara Klient","health_data_consent":true}', '{}');
select test.uid('v101-pt1@test.se') as pt1, test.uid('v101-pt2@test.se') as pt2, test.uid('v101-klient@test.se') as kl \gset
insert into coaching_relationships (trainer_id, client_id, status) values (:'pt1', :'kl', 'active'), (:'pt2', :'kl', 'active');
\set m1 '10100000-0000-4000-8000-000000000001'
\set m2 '10100000-0000-4000-8000-000000000002'
\set m3 '10100000-0000-4000-8000-000000000003'

-- Servern har granskat och sparat bilden.
set role service_role;
insert into storage.objects (bucket_id, name, owner) values ('chat-attachments', :'kl' || '/' || :'m1' || '/bild.webp', null);
reset role;

-- ------------------------------------------------- bilder och filer ---
select test.login('v101-klient@test.se');
insert into storage.objects (bucket_id, name) values ('chat-attachments', :'kl' || '/' || :'m2' || '/fusk.pdf');
-- Så här skickar appen bilden (path, ingen ref).
insert into messages (id, client_id, trainer_id, sender_id, body, attachments, sent_at, read_at)
values (:'m1', :'kl', :'pt1', :'kl', '', jsonb_build_array(jsonb_build_object('id', 'a', 'name', 'bild.jpg', 'mime', 'image/jpeg', 'size', 1, 'kind', 'image',
  'path', :'kl' || '/' || :'m1' || '/bild.webp')), now() + interval '1 year', now());
select test.fails(format($$insert into messages (client_id, trainer_id, sender_id, body, attachments) values (auth.uid(), %L, auth.uid(), '',
  '[{"id":"a","name":"x","mime":"image/webp","size":1,"kind":"image","path":"%s/%s/fusk.pdf"}]')$$, :'pt1', :'kl', :'m2'), 'ogranskad fil via path stoppas');
select test.fails(format($$insert into messages (client_id, trainer_id, sender_id, body, attachments) values (auth.uid(), %L, auth.uid(), '',
  '[{"id":"a","name":"x","mime":"image/webp","size":1,"kind":"image","ref":"storage:chat-attachments/%s/%s/bild.webp","path":"%s/%s/fusk.pdf"}]')$$, :'pt1', :'kl', :'m1', :'kl', :'m2'),
  'godkänd ref med annan path stoppas');
select test.eq((select count(*) from storage.objects where bucket_id = 'chat-attachments' and name like :'kl' || '/%'), 2::bigint, 'klienten ser sina egna filer');
select test.logout();
select test.eq((select count(*) from messages where id = :'m1'), 1::bigint, 'bild som appen skickar den går fram');
select test.eq((select sent_at <= now() and read_at is null from messages where id = :'m1'), true, 'meddelandet kan inte dateras framåt eller vara läst');

select test.login('v101-pt1@test.se');
select test.eq((select count(*) from storage.objects where bucket_id = 'chat-attachments' and name like :'kl' || '/%'), 1::bigint, 'PT:n ser bilden i sin chatt');
select test.logout();
select test.login('v101-pt2@test.se');
select test.eq((select count(*) from storage.objects where bucket_id = 'chat-attachments' and name like :'kl' || '/%'), 0::bigint, 'en annan PT ser inte filerna');
-- Försöker ge sig åtkomst genom att hänvisa till filen i ett eget meddelande.
insert into messages (id, client_id, trainer_id, sender_id, body, attachments)
values (:'m3', :'kl', :'pt2', :'pt2', '', jsonb_build_array(jsonb_build_object('id', 'a', 'name', 'x', 'mime', 'application/pdf', 'size', 1, 'kind', 'pdf', 'path', :'kl' || '/' || :'m1' || '/bild.webp')));
select test.eq((select count(*) from storage.objects where bucket_id = 'chat-attachments' and name like :'kl' || '/%'), 0::bigint, 'hänvisning i eget meddelande ger ingen åtkomst');
insert into storage.objects (bucket_id, name) values ('chat-attachments', :'kl' || '/' || :'m3' || '/plan.pdf');
select test.eq((select count(*) from storage.objects where bucket_id = 'chat-attachments' and name like :'kl' || '/%'), 1::bigint, 'PT:n ser sin egen fil');
select test.eq(is_suspended(:'pt1'), false, 'is_suspended avslöjar inget om andra');
select test.logout();

-- ---------------------------------------------------------- omdömen ---
select test.login('v101-klient@test.se');
insert into reviews (trainer_id, author_id, author_name, rating, text, created_at) values (:'pt1', :'kl', 'Falsk Kändis', 5, 'v101-omdöme', '2020-01-01');
select test.logout();
select test.eq((select author_name || ':' || (created_at > now() - interval '1 minute') from reviews where text = 'v101-omdöme'), 'Klara:true', 'omdömet får det riktiga namnet och dagens datum');

-- ------------------------------------------------------ väntelistan ---
update profiles set onboarding_completed = true where id = :'kl';
insert into waitlist (email) values ('v101-klient@test.se');
select test.eq((select claimed_by from waitlist where email = 'v101-klient@test.se'), :'kl'::uuid, 'månaden löses in');
select coavira_plus_until as plus from profiles where id = :'kl' \gset
update auth.users set email = 'v101-ny@test.se' where id = :'kl';
insert into waitlist (email) values ('v101-ny@test.se');
select test.eq((select coavira_plus_until from profiles where id = :'kl'), :'plus'::timestamptz, 'ingen andra månad efter byte av e-post');
select test.eq((select claimed_by from waitlist where email = 'v101-ny@test.se'), null::uuid, 'den andra adressen är inte inlöst');
