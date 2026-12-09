-- v87: budgetmätare i CRM:et (mål 2027).
--
-- crm_costs       – kostnader som loggas i CRM:et (kr exkl. moms), bara admin.
-- crm_budget_months(p_year) – intäkter (Coaviras del exkl. moms ur
--                   revenue_events) och loggade kostnader per månad, svensk tid.
--                   Bara administratörer.
--
-- Målen och kostnadstaken ligger i koden (src/lib/crm/budget.ts), inte här.

create table if not exists crm_costs (
  id          uuid primary key default gen_random_uuid(),
  spent_on    date not null check (spent_on between date '2020-01-01' and date '2100-12-31'),
  category    text not null check (category in ('fixed', 'marketing', 'sales', 'other')),
  amount_sek  numeric(12, 2) not null check (amount_sek > 0 and amount_sek <= 10000000),
  note        text check (char_length(note) <= 200),
  created_by  uuid references profiles on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists crm_costs_spent_on on crm_costs (spent_on desc);

alter table crm_costs enable row level security;
drop policy if exists crm_costs_admin on crm_costs;
create policy crm_costs_admin on crm_costs for all to authenticated using (is_admin()) with check (is_admin());
revoke all on crm_costs from anon;
grant select, insert, delete on crm_costs to authenticated;
revoke update, truncate on crm_costs from authenticated;

create or replace function crm_budget_months(p_year int)
returns table (month int, revenue numeric, costs numeric)
language plpgsql stable security definer set search_path = public as $$
declare
  tz constant text := 'Europe/Stockholm';
begin
  if not is_admin() then raise exception 'Bara administratörer' using errcode = '42501'; end if;
  if p_year is null or p_year < 2020 or p_year > 2100 then raise exception 'Ogiltigt år' using errcode = '22023'; end if;
  return query
  select m::int,
         coalesce((select round(sum(r.net_sek - r.vat_sek), 2) from revenue_events r
                   where r.refunded_at is null and r.environment = 'PRODUCTION'
                     and extract(year from r.occurred_at at time zone tz) = p_year
                     and extract(month from r.occurred_at at time zone tz) = m), 0),
         coalesce((select round(sum(c.amount_sek), 2) from crm_costs c
                   where extract(year from c.spent_on) = p_year and extract(month from c.spent_on) = m), 0)
  from generate_series(1, 12) m;
end $$;

revoke all on function crm_budget_months(int) from public, anon;
grant execute on function crm_budget_months(int) to authenticated;
