-- v100: väntelistan (coavira.fit/vantelista) med 1 månad gratis Coavira+.
--
-- * waitlist: en rad per e-postadress. Servern (service role) skriver via
--   /api/waitlist, administratörer läser och raderar. Ingen annan kommer åt den.
-- * Erbjudandet löses in av sig självt: när ett klientkonto med samma, BEKRÄFTADE
--   e-postadress är klart med intro-flödet förlängs Coavira Plus med 30 dagar.
--   En gång per adress (claimed_at). Kräver inget kort och förnyas inte.
-- * Raderas kontot försvinner även raden i väntelistan (claimed_by, on delete cascade).

create table waitlist (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email) and length(email) between 6 and 254 and email ~ '^[a-z0-9][^[:space:]@]*@[^[:space:]@]+\.[^[:space:]@]+$'),
  plus_days int not null default 30 check (plus_days between 1 and 366),
  utm_source text check (utm_source is null or length(utm_source) <= 100),
  utm_medium text check (utm_medium is null or length(utm_medium) <= 100),
  utm_campaign text check (utm_campaign is null or length(utm_campaign) <= 100),
  referrer text check (referrer is null or length(referrer) <= 200),
  created_at timestamptz not null default now(),
  claimed_by uuid references profiles on delete cascade,
  claimed_at timestamptz
);
create index waitlist_created_idx on waitlist (created_at desc);
create index waitlist_claimed_by_idx on waitlist (claimed_by) where claimed_by is not null;

alter table waitlist enable row level security;
create policy "waitlist: admin read" on waitlist for select to authenticated using (is_admin());
create policy "waitlist: admin delete" on waitlist for delete to authenticated using (is_admin());
revoke all on waitlist from anon, authenticated;
grant select, delete on waitlist to authenticated;

/** Lös in gratismånaden för ett konto, om dess bekräftade adress står på listan. Intern. */
create or replace function claim_waitlist_plus(p_user uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_days int;
begin
  update waitlist w
  set claimed_by = p_user, claimed_at = now()
  from auth.users u, profiles p
  where u.id = p_user and p.id = p_user
    and w.email = lower(u.email) and w.claimed_at is null
    and u.email_confirmed_at is not null
    and p.role = 'client' and p.onboarding_completed
  returning w.plus_days into v_days;
  if v_days is null then return false; end if;
  perform extend_plus(p_user, v_days);
  return true;
end;
$$;
revoke all on function claim_waitlist_plus(uuid) from public, anon, authenticated;

/** Introt klart → lös in. Ett fel här får aldrig stoppa registreringen. */
create or replace function waitlist_on_onboarded()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    perform claim_waitlist_plus(new.id);
  exception when others then
    raise warning 'waitlist claim: %', sqlerrm;
  end;
  return null;
end;
$$;
revoke all on function waitlist_on_onboarded() from public, anon, authenticated;
create trigger profiles_waitlist_plus
  after insert or update of onboarding_completed on profiles
  for each row when (new.onboarding_completed)
  execute function waitlist_on_onboarded();

/** Den som redan har ett konto när hen skriver upp sig får månaden direkt. */
create or replace function waitlist_on_joined()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_user uuid;
begin
  begin
    select id into v_user from auth.users where lower(email) = new.email limit 1;
    if v_user is not null then perform claim_waitlist_plus(v_user); end if;
  exception when others then
    raise warning 'waitlist join: %', sqlerrm;
  end;
  return null;
end;
$$;
revoke all on function waitlist_on_joined() from public, anon, authenticated;
create trigger waitlist_claim_existing after insert on waitlist for each row execute function waitlist_on_joined();
