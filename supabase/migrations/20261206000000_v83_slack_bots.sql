-- v83: Slackbottar – "Dev Helper" (patchnoteringar och säkerhetskontroller)
-- och "Coavira Möten" (bokade möten och PT:er från CRM:et som skapar konto).
--
-- * slack_outbox: händelser som ska ut i Slack. Databasens triggrar lägger dit
--   dem; servern (GET /api/crm/slack/tick, schemalagd) skickar dem och markerar
--   dem som skickade. dedupe_key gör att samma sak bara annonseras en gång.
--     - pt_signup:      ett PT-konto skapas (från CRM:et eller okänt)
--     - pt_activated:   en PT blir aktiverad (syns i Hitta PT)
--     - meeting_booked: ett samtal bokas på en lead i CRM:et
--   Leads som skapar PT-konto markeras dessutom som konverterade direkt (samma
--   regel som crm_sync_conversions, men utan att någon behöver trycka).
-- * security_check_runs: resultatet av de schemalagda säkerhetskontrollerna
--   (GitHub Actions). Senaste misslyckade körningen visas som en varning i
--   adminpanelen tills en körning går igenom.
-- Allt är stängt för användare: bara admin läser, bara servern skriver.

create table slack_outbox (
  id          uuid primary key default gen_random_uuid(),
  bot         text not null check (bot in ('dev', 'meetings')),
  kind        text not null check (char_length(kind) between 1 and 60),
  payload     jsonb not null default '{}',
  dedupe_key  text not null unique check (char_length(dedupe_key) between 1 and 300),
  created_at  timestamptz not null default now(),
  sent_at     timestamptz,
  attempts    int not null default 0,
  last_error  text check (char_length(last_error) <= 500)
);
create index slack_outbox_pending_idx on slack_outbox (created_at) where sent_at is null;

create table security_check_runs (
  id          uuid primary key default gen_random_uuid(),
  status      text not null check (status in ('pass', 'fail')),
  -- [{ "name": "...", "status": "pass" | "fail" | "skip", "detail": "..." }]
  checks      jsonb not null default '[]' check (jsonb_typeof(checks) = 'array'),
  commit_sha  text check (char_length(commit_sha) <= 64),
  run_url     text check (run_url is null or (char_length(run_url) <= 500 and run_url ~* '^https://')),
  created_at  timestamptz not null default now()
);
create index security_check_runs_created_idx on security_check_runs (created_at desc);

alter table slack_outbox enable row level security;
alter table security_check_runs enable row level security;
create policy "slack outbox: admin read" on slack_outbox for select to authenticated using (is_admin());
create policy "security runs: admin read" on security_check_runs for select to authenticated using (is_admin());
revoke all on slack_outbox, security_check_runs from anon;
revoke insert, update, delete, truncate on slack_outbox, security_check_runs from authenticated;
grant select on slack_outbox, security_check_runs to authenticated;

/** Intern: lägg en händelse i kön (samma dedupe_key bara en gång). */
create or replace function slack_enqueue(p_bot text, p_kind text, p_key text, p_payload jsonb)
returns void language sql security definer set search_path = public as $$
  insert into slack_outbox (bot, kind, dedupe_key, payload)
  values (p_bot, p_kind, left(p_key, 300), coalesce(p_payload, '{}'))
  on conflict (dedupe_key) do nothing;
$$;
revoke all on function slack_enqueue(text, text, text, jsonb) from public, anon, authenticated;
grant execute on function slack_enqueue(text, text, text, jsonb) to service_role;

-- ============================================================ nya PT:er ===
create or replace function v83_on_trainer_created()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_email text;
  v_name text;
  l crm_leads;
begin
  select lower(email) into v_email from auth.users where id = new.id;
  select full_name into v_name from profiles where id = new.id;
  if v_email is not null then
    select * into l from crm_leads where email_key = v_email and converted_user_id is null limit 1;
  end if;
  if l.id is not null then
    -- En PT vi har bearbetat: markera leaden som konverterad direkt.
    update crm_leads set converted_user_id = new.id, converted_at = now(), status = 'customer' where id = l.id;
    insert into crm_activities (lead_id, kind, body, occurred_at) values (l.id, 'converted', 'Registrerade ett PT-konto', now());
  end if;
  perform slack_enqueue('meetings', 'pt_signup', 'pt_signup:' || new.id, jsonb_build_object(
    'user_id', new.id,
    'name', coalesce(v_name, l.name),
    'city', nullif(coalesce(nullif(new.city, ''), l.city), ''),
    'from_crm', l.id is not null,
    'lead_id', l.id,
    'lead_name', l.name,
    'lead_status', l.status,
    'instagram', l.instagram,
    'gym', l.gym,
    'meeting_at', l.meeting_at,
    'lead_created_at', l.created_at
  ));
  return new;
exception when others then
  -- Slack får aldrig stoppa en registrering.
  raise warning 'v83_on_trainer_created: %', sqlerrm;
  return new;
end;
$$;
create trigger trainers_v83_slack after insert on trainers
  for each row execute function v83_on_trainer_created();

create or replace function v83_on_trainer_activated()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  l crm_leads;
begin
  if new.is_pt_activated and not coalesce(old.is_pt_activated, false) then
    select * into l from crm_leads where converted_user_id = new.id limit 1;
    perform slack_enqueue('meetings', 'pt_activated', 'pt_activated:' || new.id, jsonb_build_object(
      'user_id', new.id,
      'name', (select full_name from profiles where id = new.id),
      'city', nullif(new.city, ''),
      'from_crm', l.id is not null,
      'lead_id', l.id
    ));
  end if;
  return new;
exception when others then
  raise warning 'v83_on_trainer_activated: %', sqlerrm;
  return new;
end;
$$;
create trigger trainers_v83_activated after update of is_pt_activated on trainers
  for each row execute function v83_on_trainer_activated();

-- =========================================================== CRM-möten ===
create or replace function v83_on_lead_meeting()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.meeting_at is not null and new.meeting_at > now()
     and (tg_op = 'INSERT' or new.meeting_at is distinct from old.meeting_at) then
    perform slack_enqueue('meetings', 'meeting_booked', 'crm_meeting:' || new.id || ':' || extract(epoch from new.meeting_at)::bigint, jsonb_build_object(
      'source', 'crm',
      'lead_id', new.id,
      'name', new.name,
      'gym', new.gym,
      'city', new.city,
      'instagram', new.instagram,
      'start', new.meeting_at,
      'rescheduled', tg_op = 'UPDATE' and old.meeting_at is not null,
      'booked_by', (select full_name from profiles where id = auth.uid())
    ));
  end if;
  return new;
exception when others then
  raise warning 'v83_on_lead_meeting: %', sqlerrm;
  return new;
end;
$$;
create trigger crm_leads_v83_meeting after insert or update of meeting_at on crm_leads
  for each row execute function v83_on_lead_meeting();

revoke all on function v83_on_trainer_created() from public, anon, authenticated;
revoke all on function v83_on_trainer_activated() from public, anon, authenticated;
revoke all on function v83_on_lead_meeting() from public, anon, authenticated;

-- ===================================================== säkerhetskontroller ===
/** Server (POST /api/crm/security-report): spara en körning. Returnerar föregående status. */
create or replace function record_security_check(p_status text, p_checks jsonb, p_commit text, p_run_url text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_prev text;
begin
  select status into v_prev from security_check_runs order by created_at desc limit 1;
  insert into security_check_runs (status, checks, commit_sha, run_url)
  values (p_status, coalesce(p_checks, '[]'), left(p_commit, 64), p_run_url);
  return v_prev;
end;
$$;
revoke all on function record_security_check(text, jsonb, text, text) from public, anon, authenticated;
grant execute on function record_security_check(text, jsonb, text, text) to service_role;

/** Admin: senaste säkerhetskörningen (för varningen i adminpanelen). */
create or replace function admin_security_status()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r security_check_runs;
  v_since timestamptz;
begin
  if not is_admin() then raise exception 'Bara administratörer' using errcode = '42501'; end if;
  select * into r from security_check_runs order by created_at desc limit 1;
  if not found then return null; end if;
  -- Sedan när har det varit rött (första misslyckade körningen i följd)?
  if r.status = 'fail' then
    select min(created_at) into v_since from security_check_runs
    where created_at > coalesce((select max(created_at) from security_check_runs where status = 'pass'), '-infinity');
  end if;
  return jsonb_build_object('status', r.status, 'checks', r.checks, 'commit_sha', r.commit_sha, 'run_url', r.run_url,
                            'created_at', r.created_at, 'failing_since', v_since);
end;
$$;
revoke all on function admin_security_status() from public, anon;
grant execute on function admin_security_status() to authenticated;
