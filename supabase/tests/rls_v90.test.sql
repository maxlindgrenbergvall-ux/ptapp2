-- v90: Mailat (email_sent) och författarnamn på anteckningar och händelser.
do $$
declare
  admin uuid := gen_random_uuid();
  lead uuid;
  n text;
  a text;
begin
  insert into auth.users (id, email, raw_user_meta_data) values (admin, 'max.testsson@coavira.fit', '{}');
  insert into app_admins (user_id) values (admin);
  insert into crm_leads (name, segment, source) values ('V90 Testlead', 'freelance', 'manual') returning id into lead;

  insert into crm_activities (lead_id, kind, created_by) values (lead, 'email_sent', admin);
  select author_name into a from crm_activities where lead_id = lead and kind = 'email_sent';
  if a is distinct from 'Max' then raise exception 'händelsens författare blev %', a; end if;

  -- Ett skickat namn skrivs över av databasen.
  insert into crm_notes (lead_id, author_id, body, author_name) values (lead, admin, 'Ringde', 'Någon annan');
  select author_name into n from crm_notes where lead_id = lead;
  if n is distinct from 'Max' then raise exception 'anteckningens författare blev %', n; end if;

  update auth.users set raw_user_meta_data = '{"full_name": "simon andersson"}' where id = admin;
  if crm_author_name(admin) <> 'Simon' then raise exception 'full_name används inte: %', crm_author_name(admin); end if;

  begin
    insert into crm_activities (lead_id, kind) values (lead, 'fax_sent');
    raise exception 'okänd aktivitetstyp godtogs';
  exception when check_violation then null;
  end;

  delete from crm_leads where id = lead;
  delete from app_admins where user_id = admin;
  delete from auth.users where id = admin;
  raise notice 'ok   v90: Mailat godtas, författarnamn sätts av databasen (e-post → Max, full_name → Simon)';
end $$;

-- authenticated får inte anropa namnfunktionen direkt (läser auth.users).
do $$
begin
  if has_function_privilege('authenticated', 'crm_author_name(uuid)', 'execute') then
    raise exception 'authenticated kan anropa crm_author_name';
  end if;
  raise notice 'ok   v90: crm_author_name är stängd för klienter';
end $$;
