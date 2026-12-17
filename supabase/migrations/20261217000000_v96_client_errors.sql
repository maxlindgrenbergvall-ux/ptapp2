-- v96: felrapporter från appen (egen felövervakning, ingen extern tjänst).
--
-- Webbläsaren/appen skickar okända fel till /api/track/error, som tvättar dem
-- (inga e-postadresser, id:n, nummer eller tokens) och sparar dem här med
-- service role. Raderna är anonyma: ingen användare, ingen IP, ingen hel
-- user agent. Bara administratörer kan läsa (is_admin(), v47). Rader äldre än
-- 30 dagar raderas av servern.

create table client_errors (
  id bigint generated always as identity primary key,
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{16,64}$'),
  kind text not null check (kind in ('render', 'error', 'rejection')),
  message text not null check (length(message) between 1 and 300),
  digest text check (digest is null or length(digest) <= 40),
  path text not null check (path ~ '^/' and length(path) <= 200 and path !~ '[?#@]'),
  release text check (release is null or release ~ '^[0-9a-z]{1,12}$'),
  platform text not null check (platform in ('web', 'ios', 'android')),
  browser text check (browser is null or length(browser) <= 40),
  created_at timestamptz not null default now()
);

create index client_errors_created_idx on client_errors (created_at desc);
create index client_errors_fingerprint_idx on client_errors (fingerprint, created_at desc);

alter table client_errors enable row level security;
create policy "client errors: admin read" on client_errors for select to authenticated using (is_admin());

revoke all on client_errors from anon;
revoke insert, update, delete, truncate on client_errors from authenticated;
grant select on client_errors to authenticated;
