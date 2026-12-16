-- ============================================================================
-- Coavira v95: din vanliga kalender i appen (Google Kalender, Outlook, iCloud)
-- utan Google- eller Apple-inloggning.
--
-- * Användaren klistrar in kalenderns hemliga iCal-adress. Servern hämtar den
--   (src/app/api/calendar/external) och appen visar tiderna som "upptaget" i
--   Mina pass. Ingenting skrivs tillbaka till kalendern.
-- * Adressen är en hemlighet: bara ägaren kan läsa, ändra eller ta bort den
--   (RLS). PT:er och andra användare ser den aldrig. Raden försvinner med kontot.
-- * Bara https-adresser från kända kalendertjänster sparas (samma kontroll görs
--   i servern innan något hämtas).
--
-- Körs efter 20261211000000_v90_crm_email_sent_authors.sql.
-- ============================================================================

create table if not exists external_calendars (
  user_id     uuid primary key references profiles on delete cascade,
  url         text not null
              check (char_length(url) <= 1000
                     and url ~ '^https://(calendar\.google\.com|outlook\.office365\.com|outlook\.live\.com|outlook\.office\.com|([a-z0-9-]+\.)*icloud\.com)/'),
  updated_at  timestamptz not null default now()
);

alter table external_calendars enable row level security;
create policy "external_calendars: read own" on external_calendars for select to authenticated
  using (user_id = auth.uid());
create policy "external_calendars: insert own" on external_calendars for insert to authenticated
  with check (user_id = auth.uid());
create policy "external_calendars: update own" on external_calendars for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "external_calendars: delete own" on external_calendars for delete to authenticated
  using (user_id = auth.uid());
revoke all on external_calendars from anon;
