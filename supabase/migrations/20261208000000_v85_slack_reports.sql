-- v85: Slackbottarna slutar spamma – schemalagda rapporter i stället.
--
-- Mötesboten postar inte längre varje bokat samtal. I stället:
--   morgonrapport (vardagar 07:00), söndagsrapport (18:00) och veckoanalys
--   (fredagar 20:00), med knappar som visar en persons möten bara för den
--   som klickar. Rapporterna byggs av servern (GET /api/crm/slack/tick).
-- För det behövs:
--   * crm_leads.meeting_booked_by – vem som bokade samtalet (sätts automatiskt).
--   * crm_status_changes – logg över hur leads rör sig i pipelinen.
--   * slack_crm_meetings / slack_pipeline_summary – läses av servern (service role).
-- Dev Helper postar inte efter varje kontroll. Händelser (nya versioner,
-- ändringar, säkerhetskontroller) läggs i slack_outbox som kind = 'devlog' och
-- skickas samlat som "Patch Notes" (schema eller /patchnotes i Slack).

-- -------------------------------------------------- vem bokade samtalet ---
alter table crm_leads add column if not exists meeting_booked_by uuid references auth.users (id) on delete set null;

create or replace function v85_lead_meeting_owner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.meeting_at is not null and (tg_op = 'INSERT' or new.meeting_at is distinct from old.meeting_at) then
    new.meeting_booked_by := coalesce(auth.uid(), new.meeting_booked_by, new.created_by);
  end if;
  return new;
end;
$$;
drop trigger if exists crm_leads_v85_meeting_owner on crm_leads;
create trigger crm_leads_v85_meeting_owner before insert or update of meeting_at on crm_leads
  for each row execute function v85_lead_meeting_owner();
update crm_leads set meeting_booked_by = created_by where meeting_at is not null and meeting_booked_by is null;

-- Inga löpande inlägg om enskilda bokningar längre (rapporterna tar över).
drop trigger if exists crm_leads_v83_meeting on crm_leads;
update slack_outbox set sent_at = now(), last_error = 'v85: ersatt av rapporterna'
where sent_at is null and kind in ('meeting_booked', 'meeting_reminder', 'meetings_digest');

-- ------------------------------------------------- pipelinens rörelser ---
create table if not exists crm_status_changes (
  id          uuid primary key default gen_random_uuid(),
  lead_id     uuid not null references crm_leads (id) on delete cascade,
  from_status crm_status,
  to_status   crm_status not null,
  changed_by  uuid references auth.users (id) on delete set null,
  changed_at  timestamptz not null default now()
);
create index if not exists crm_status_changes_time on crm_status_changes (changed_at desc);
alter table crm_status_changes enable row level security;
drop policy if exists "status changes: admin read" on crm_status_changes;
create policy "status changes: admin read" on crm_status_changes for select to authenticated using (is_admin());
revoke all on crm_status_changes from anon;
revoke insert, update, delete, truncate on crm_status_changes from authenticated;

create or replace function v85_log_status_change()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into crm_status_changes (lead_id, from_status, to_status, changed_by)
    values (new.id, case when tg_op = 'UPDATE' then old.status end, new.status, auth.uid());
  end if;
  return new;
exception when others then
  raise warning 'v85_log_status_change: %', sqlerrm;
  return new;
end;
$$;
drop trigger if exists crm_leads_v85_status_log on crm_leads;
create trigger crm_leads_v85_status_log after insert or update of status on crm_leads
  for each row execute function v85_log_status_change();

revoke all on function v85_lead_meeting_owner() from public, anon, authenticated;
revoke all on function v85_log_status_change() from public, anon, authenticated;

-- ------------------------------------------------ läses av mötesboten ---
/** Server: CRM-samtal mellan två tidpunkter, med e-post till den som bokade (för "Simons möten"). */
create or replace function slack_crm_meetings(p_from timestamptz, p_to timestamptz)
returns jsonb language sql stable security definer set search_path = public, auth as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id, 'name', l.name, 'gym', l.gym, 'city', l.city, 'meeting_at', l.meeting_at,
    'owner_email', lower(u.email), 'owner_name', p.full_name,
    'no_show', exists (select 1 from crm_activities a where a.lead_id = l.id and a.kind = 'no_show'
                         and a.occurred_at between l.meeting_at - interval '1 day' and l.meeting_at + interval '2 days')
  ) order by l.meeting_at), '[]')
  from crm_leads l
  left join auth.users u on u.id = coalesce(l.meeting_booked_by, l.created_by)
  left join profiles p on p.id = u.id
  where l.meeting_at >= p_from and l.meeting_at < p_to;
$$;
revoke all on function slack_crm_meetings(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function slack_crm_meetings(timestamptz, timestamptz) to service_role;

/** Server: hur pipelinen rört sig mellan två tidpunkter (fredagens veckoanalys). */
create or replace function slack_pipeline_summary(p_from timestamptz, p_to timestamptz)
returns jsonb language sql stable security definer set search_path = public, auth as $$
  select jsonb_build_object(
    'new_leads', (select count(*) from crm_leads where created_at >= p_from and created_at < p_to),
    'moves', (
      select coalesce(jsonb_agg(jsonb_build_object('from', m.from_status, 'to', m.to_status, 'count', m.n) order by m.n desc), '[]')
      from (
        select from_status, to_status, count(*) n from crm_status_changes
        where changed_at >= p_from and changed_at < p_to and from_status is not null
        group by 1, 2
      ) m
    ),
    'won', (select count(distinct lead_id) from crm_status_changes where changed_at >= p_from and changed_at < p_to and to_status = 'customer'),
    'lost', (select count(distinct lead_id) from crm_status_changes where changed_at >= p_from and changed_at < p_to and to_status = 'not_relevant'),
    'converted', (select count(*) from crm_activities where kind = 'converted' and occurred_at >= p_from and occurred_at < p_to),
    'calls_booked', (select count(*) from crm_activities where kind = 'call_booked' and occurred_at >= p_from and occurred_at < p_to),
    'calls_held', (select count(*) from crm_activities where kind = 'call_held' and occurred_at >= p_from and occurred_at < p_to),
    'no_shows', (select count(*) from crm_activities where kind = 'no_show' and occurred_at >= p_from and occurred_at < p_to),
    'dms_sent', (select count(*) from crm_activities where kind = 'dm_sent' and occurred_at >= p_from and occurred_at < p_to),
    'replies', (select count(*) from crm_activities where kind in ('dm_reply', 'email_reply') and occurred_at >= p_from and occurred_at < p_to),
    'by_status', (select coalesce(jsonb_object_agg(s.status, s.n), '{}') from (select status, count(*) n from crm_leads group by 1) s)
  );
$$;
revoke all on function slack_pipeline_summary(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function slack_pipeline_summary(timestamptz, timestamptz) to service_role;

-- ----------------------------------------------- Dev Helpers händelser ---
create index if not exists slack_outbox_devlog_idx on slack_outbox (created_at) where kind = 'devlog' and sent_at is null;
