-- v84: rättvisare siffror i statistiken.
--
-- * Stripes testköp (Checkout-sessioner som börjar på cs_test_) räknas som
--   SANDBOX och syns inte längre i intäkter, MRR eller prognos. Redan sparade
--   intäkter från testköp flyttas till SANDBOX.
-- * "Betalande" klienter och "Bokat PT" i tratten räknar bara riktiga köp:
--   inte testköp, inte 0-kronorsposterna från v11 (kind = 'legacy', pass från
--   före betalning i appen).
-- * Nytt: kpis.pts.selling (PT:er som sålt minst ett riktigt paket) och
--   traffic.totals.last_view_at (senaste registrerade besöket).

create or replace function v84_is_test_session(p_session text)
returns boolean language sql immutable as $$ select coalesce(p_session like 'cs\_test\_%', false) $$;
create or replace function v84_environment(p_session text)
returns text language sql immutable as $$ select case when v84_is_test_session(p_session) then 'SANDBOX' else 'PRODUCTION' end $$;

-- ------------------------------------------- intäkter från testköp ---
create or replace function v82_on_purchase_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_fee numeric;
  v_gmv numeric;
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    v_fee := coalesce((select fee_sek from checkout_fees where checkout_id = new.checkout_id), 0);
    v_gmv := coalesce((select sum(price_sek) from purchases where checkout_id = new.checkout_id), 0) + v_fee;
    insert into revenue_events (provider, external_id, kind, event_type, user_id, product_id, store,
                                gross_sek, net_sek, vat_sek, gmv_sek, environment, occurred_at)
    values ('stripe', 'checkout:' || new.checkout_id, 'pt_booking', 'PT_BOOKING_FEE', new.client_id, new.trainer_id::text, 'STRIPE',
            v_fee, v_fee, v82_stripe_vat(v_fee), v_gmv, v84_environment(new.stripe_session_id), coalesce(new.paid_at, now()))
    on conflict (provider, external_id) do nothing;
  elsif new.status = 'refunded' and old.status is distinct from 'refunded' then
    update revenue_events set refunded_at = now()
    where provider = 'stripe' and external_id = 'checkout:' || new.checkout_id and refunded_at is null;
  end if;
  return new;
end;
$$;

create or replace function v82_on_boost_status()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    insert into revenue_events (provider, external_id, kind, event_type, user_id, product_id, store,
                                gross_sek, net_sek, vat_sek, gmv_sek, period_days, period_end, environment, occurred_at)
    values ('stripe', 'boost:' || new.id, 'boost', 'ONE_TIME', new.trainer_id, 'web_boost', 'STRIPE',
            new.price_sek, new.price_sek, v82_stripe_vat(new.price_sek), new.price_sek, new.duration_days, new.ends_at, v84_environment(new.stripe_session_id), coalesce(new.paid_at, now()))
    on conflict (provider, external_id) do nothing;
  elsif new.status = 'refunded' and old.status is distinct from 'refunded' then
    update revenue_events set refunded_at = now() where provider = 'stripe' and external_id = 'boost:' || new.id and refunded_at is null;
  end if;
  return new;
end;
$$;

create or replace function v82_on_plus_status()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    insert into revenue_events (provider, external_id, kind, event_type, user_id, product_id, store,
                                gross_sek, net_sek, vat_sek, gmv_sek, period_days, period_end, environment, occurred_at)
    values ('stripe', 'plus:' || new.id, 'plus', 'ONE_TIME', new.user_id, 'web_plus_' || new.days || 'd', 'STRIPE',
            new.price_sek, new.price_sek, v82_stripe_vat(new.price_sek), new.price_sek, new.days,
            coalesce(new.paid_at, now()) + make_interval(days => new.days), v84_environment(new.stripe_session_id), coalesce(new.paid_at, now()))
    on conflict (provider, external_id) do nothing;
  elsif new.status = 'refunded' and old.status is distinct from 'refunded' then
    update revenue_events set refunded_at = now() where provider = 'stripe' and external_id = 'plus:' || new.id and refunded_at is null;
  end if;
  return new;
end;
$$;

update revenue_events e set environment = 'SANDBOX'
where e.provider = 'stripe' and e.environment = 'PRODUCTION' and (
     exists (select 1 from purchases u where e.external_id = 'checkout:' || u.checkout_id and v84_is_test_session(u.stripe_session_id))
  or exists (select 1 from trainer_boosts b where e.external_id = 'boost:' || b.id and v84_is_test_session(b.stripe_session_id))
  or exists (select 1 from plus_purchases l where e.external_id = 'plus:' || l.id and v84_is_test_session(l.stripe_session_id)));

-- --------------------------------------------------- analysfunktionen ---
create or replace function get_admin_crm_analytics(period_days int default 30)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
#variable_conflict use_column
declare
  tz constant text := 'Europe/Stockholm';
  v_days int := least(greatest(coalesce(get_admin_crm_analytics.period_days, 30), 1), 365);
  v_today date := (now() at time zone tz)::date;
  v_month date := date_trunc('month', v_today)::date;
  v_quarter date := date_trunc('quarter', v_today)::date;
  v_year date := date_trunc('year', v_today)::date;
  v_month_end date := (date_trunc('month', v_today) + interval '1 month' - interval '1 day')::date;
  v_month_ts timestamptz := v_month::timestamp at time zone tz;
  v_next_month_ts timestamptz := (v_month + interval '1 month')::timestamp at time zone tz;
  v_from date := v_today - (v_days - 1);
  v_from_ts timestamptz := (v_today - (v_days - 1))::timestamp at time zone tz;
  r jsonb := '{}'::jsonb;
begin
  if not is_admin() then raise exception 'Bara administratörer' using errcode = '42501'; end if;

  create temp table if not exists v82_rev on commit drop as select * from revenue_events limit 0;
  truncate v82_rev;
  insert into v82_rev select * from revenue_events where refunded_at is null and environment = 'PRODUCTION';

  -- Aktiva prenumerationer: senaste intäkten per kund och produkt med perioden kvar.
  create temp table if not exists v82_subs (provider text, user_id uuid, product_id text, net_sek numeric, period_days int, period_end timestamptz, will_renew boolean) on commit drop;
  truncate v82_subs;
  insert into v82_subs
  select s.provider, s.user_id, s.product_id, s.net_sek, coalesce(s.period_days, 30), s.period_end,
         coalesce((select e.event_type not in ('cancelled', 'expired')
                   from subscription_events e
                   where e.provider = s.provider and e.user_id is not distinct from s.user_id
                     and e.product_id is not distinct from s.product_id and e.occurred_at >= s.occurred_at
                     and e.environment = 'PRODUCTION'
                   order by e.occurred_at desc limit 1), true)
  from (
    select distinct on (provider, user_id, product_id) *
    from v82_rev where is_subscription
    order by provider, user_id, product_id, occurred_at desc
  ) s
  where s.period_end > now();

  r := r || jsonb_build_object(
    'generated_at', now(),
    'period_days', v_days,
    'calendar', jsonb_build_object('today', v_today, 'month_start', v_month, 'month_end', v_month_end,
                                   'days_in_month', extract(day from v_month_end)::int, 'days_passed', extract(day from v_today)::int,
                                   'quarter_start', v_quarter, 'year_start', v_year)
  );

  -- ---------------------------------------------------------- ekonomi ---
  r := r || jsonb_build_object('economy', jsonb_build_object(
    'month', (
      select jsonb_object_agg(t.provider, t.v) from (
        select p.provider, jsonb_build_object(
          'gross', coalesce(sum(e.gross_sek), 0), 'store_fee', coalesce(sum(e.store_fee_sek), 0),
          'net', coalesce(sum(e.net_sek), 0), 'vat', coalesce(sum(e.vat_sek), 0), 'gmv', coalesce(sum(e.gmv_sek), 0),
          'one_off_net', coalesce(sum(e.net_sek) filter (where not e.is_subscription), 0),
          'recurring_net', coalesce(sum(e.net_sek) filter (where e.is_subscription), 0),
          'count', count(e.id)) v
        from (values ('stripe'), ('revenuecat')) p(provider)
        left join v82_rev e on e.provider = p.provider and e.occurred_at >= v_month_ts
        group by p.provider
      ) t
    ),
    'vat_periods', (
      select jsonb_object_agg(t.name, t.v) from (
        select per.name, jsonb_build_object(
          'from', per.start,
          'stripe_gross', coalesce(sum(e.gross_sek) filter (where e.provider = 'stripe'), 0),
          'stripe_vat', coalesce(sum(e.vat_sek) filter (where e.provider = 'stripe'), 0),
          'revenuecat_gross', coalesce(sum(e.gross_sek) filter (where e.provider = 'revenuecat'), 0),
          'revenuecat_net', coalesce(sum(e.net_sek) filter (where e.provider = 'revenuecat'), 0)) v
        from (values ('month', v_month), ('quarter', v_quarter), ('year', v_year)) per(name, start)
        left join v82_rev e on e.occurred_at >= per.start::timestamp at time zone tz
        group by per.name, per.start
      ) t
    ),
    'mrr', jsonb_build_object(
      'stripe', coalesce((select round(sum(net_sek * 30.0 / period_days), 2) from v82_subs where provider = 'stripe'), 0),
      'revenuecat', coalesce((select round(sum(net_sek * 30.0 / period_days), 2) from v82_subs where provider = 'revenuecat'), 0),
      'subscriptions', (select count(*) from v82_subs)
    ),
    'remaining_renewals', jsonb_build_object(
      'stripe', coalesce((select sum(net_sek) from v82_subs where provider = 'stripe' and will_renew and period_end < v_next_month_ts), 0),
      'revenuecat', coalesce((select sum(net_sek) from v82_subs where provider = 'revenuecat' and will_renew and period_end < v_next_month_ts), 0)
    ),
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'date', d.day,
        'stripe_net', coalesce(x.stripe_net, 0), 'stripe_gross', coalesce(x.stripe_gross, 0), 'stripe_vat', coalesce(x.stripe_vat, 0),
        'revenuecat_net', coalesce(x.rc_net, 0), 'revenuecat_gross', coalesce(x.rc_gross, 0), 'gmv', coalesce(x.gmv, 0)) order by d.day), '[]')
      from generate_series(v_month, v_today, interval '1 day') d(day)
      left join (
        select (occurred_at at time zone tz)::date as day,
               sum(net_sek) filter (where provider = 'stripe') stripe_net,
               sum(gross_sek) filter (where provider = 'stripe') stripe_gross,
               sum(vat_sek) filter (where provider = 'stripe') stripe_vat,
               sum(net_sek) filter (where provider = 'revenuecat') rc_net,
               sum(gross_sek) filter (where provider = 'revenuecat') rc_gross,
               sum(gmv_sek) gmv
        from v82_rev where occurred_at >= v_month_ts group by 1
      ) x on x.day = d.day::date
    )
  ));

  -- ---------------------------------------------------------- trafik ---
  r := r || jsonb_build_object('traffic', jsonb_build_object(
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object('date', d.day, 'visitors', coalesce(x.visitors, 0), 'views', coalesce(x.views, 0)) order by d.day), '[]')
      from generate_series(v_from, v_today, interval '1 day') d(day)
      left join (
        select (created_at at time zone tz)::date as day, count(distinct visitor_hash) visitors, count(*) views
        from landing_page_views where event = 'pageview' and created_at >= v_from_ts group by 1
      ) x on x.day = d.day::date
    ),
    'totals', (
      select jsonb_build_object(
        -- visitor_hash byts varje dygn: unika besökare = unika per dag, summerat.
        'visitors', count(distinct (visitor_hash, (created_at at time zone tz)::date)) filter (where event = 'pageview'),
        'views', count(*) filter (where event = 'pageview'),
        'cta_signup', count(*) filter (where event = 'cta_signup'),
        'cta_find_pt', count(*) filter (where event = 'cta_find_pt'),
        -- v84: senaste registrerade besöket någonsin (visar om spårningen alls når fram).
        'last_view_at', (select max(created_at) from landing_page_views where event = 'pageview'))
      from landing_page_views where created_at >= v_from_ts
    ),
    'sources', (
      select coalesce(jsonb_agg(jsonb_build_object('source', s.source, 'visitors', s.visitors) order by s.visitors desc), '[]')
      from (
        select coalesce(nullif(utm_source, ''), nullif(referrer, ''), 'Direkt') source,
               count(distinct (visitor_hash, (created_at at time zone tz)::date)) visitors
        from landing_page_views where event = 'pageview' and created_at >= v_from_ts
        group by 1 order by 2 desc limit 6
      ) s
    ),
    'funnel', jsonb_build_object(
      'signups', (select count(*) from profiles where created_at >= v_from_ts),
      'booked_pt', (select count(distinct u.client_id) from purchases u where u.status = 'paid' and u.kind <> 'legacy' and u.price_sek > 0 and not v84_is_test_session(u.stripe_session_id) and u.paid_at >= v_from_ts),
      'plus', (select count(distinct user_id) from v82_rev where kind = 'plus' and event_type <> 'RENEWAL' and occurred_at >= v_from_ts)
    )
  ));

  -- ------------------------------------------------------- aktivitet ---
  r := r || jsonb_build_object('activity', jsonb_build_object(
    'active_now', jsonb_build_object(
      'trainer', (select count(*) from profiles where role = 'trainer' and last_seen_at > now() - interval '15 minutes'),
      'client', (select count(*) from profiles where role = 'client' and last_seen_at > now() - interval '15 minutes')
    ),
    'dau', (select count(*) from user_activity_logs where activity_date = v_today),
    'wau', (select count(distinct user_id) from user_activity_logs where activity_date > v_today - 7),
    'mau', (select count(distinct user_id) from user_activity_logs where activity_date > v_today - 30),
    'daily', (
      select coalesce(jsonb_agg(jsonb_build_object('date', d.day, 'trainer', coalesce(x.pt, 0), 'client', coalesce(x.cl, 0)) order by d.day), '[]')
      from generate_series(v_today - 29, v_today, interval '1 day') d(day)
      left join (
        select activity_date, count(*) filter (where role = 'trainer') pt, count(*) filter (where role = 'client') cl
        from user_activity_logs where activity_date > v_today - 30 group by 1
      ) x on x.activity_date = d.day::date
    )
  ));

  -- ------------------------------------------------------- tillväxt ---
  r := r || jsonb_build_object('growth', jsonb_build_object(
    'weekly', (
      select coalesce(jsonb_agg(jsonb_build_object('period', w.start, 'trainer', coalesce(x.pt, 0), 'client', coalesce(x.cl, 0)) order by w.start), '[]')
      from generate_series(date_trunc('week', v_today)::date - 77, date_trunc('week', v_today)::date, interval '7 days') w(start)
      left join (
        select date_trunc('week', (created_at at time zone tz))::date wk,
               count(*) filter (where role = 'trainer') pt, count(*) filter (where role = 'client') cl
        from profiles group by 1
      ) x on x.wk = w.start::date
    ),
    'monthly', (
      select coalesce(jsonb_agg(jsonb_build_object('period', m.start, 'trainer', coalesce(x.pt, 0), 'client', coalesce(x.cl, 0)) order by m.start), '[]')
      from generate_series(v_month - interval '11 months', v_month, interval '1 month') m(start)
      left join (
        select date_trunc('month', (created_at at time zone tz))::date mo,
               count(*) filter (where role = 'trainer') pt, count(*) filter (where role = 'client') cl
        from profiles group by 1
      ) x on x.mo = m.start::date
    )
  ));

  -- ---------------------------------------------------- Coavira Plus ---
  r := r || jsonb_build_object('plus', jsonb_build_object(
    'active', (select count(*) from profiles where role = 'client' and (is_coavira_plus or coalesce(coavira_plus_until > now(), false))),
    'new_this_month', (select count(distinct user_id) from v82_rev where kind = 'plus' and event_type <> 'RENEWAL' and occurred_at >= v_month_ts),
    'churned_this_month', (select count(distinct coalesce(user_id::text, external_id)) from subscription_events
                           where event_type = 'expired' and environment = 'PRODUCTION' and occurred_at >= v_month_ts),
    'cancelled_this_month', (select count(distinct coalesce(user_id::text, external_id)) from subscription_events
                             where event_type = 'cancelled' and environment = 'PRODUCTION' and occurred_at >= v_month_ts),
    'avg_lifetime_days', (
      select round(avg(extract(epoch from (x.ended - x.started)) / 86400)::numeric, 1)
      from (
        select e.user_id, max(e.occurred_at) ended,
               (select min(v.occurred_at) from revenue_events v where v.user_id = e.user_id and v.kind = 'plus') started
        from subscription_events e
        where e.event_type = 'expired' and e.environment = 'PRODUCTION' and e.user_id is not null
        group by e.user_id
      ) x where x.started is not null and x.ended > x.started
    ),
    'monthly', (
      select coalesce(jsonb_agg(jsonb_build_object('period', m.start, 'new', coalesce(n.cnt, 0), 'churned', coalesce(c.cnt, 0)) order by m.start), '[]')
      from generate_series(v_month - interval '11 months', v_month, interval '1 month') m(start)
      left join (
        select date_trunc('month', occurred_at at time zone tz)::date mo, count(distinct user_id) cnt
        from v82_rev where kind = 'plus' and event_type <> 'RENEWAL' group by 1
      ) n on n.mo = m.start::date
      left join (
        select date_trunc('month', occurred_at at time zone tz)::date mo, count(distinct coalesce(user_id::text, external_id)) cnt
        from subscription_events where event_type = 'expired' and environment = 'PRODUCTION' group by 1
      ) c on c.mo = m.start::date
    )
  ));

  -- ------------------------------------------------------------ KPI ---
  r := r || jsonb_build_object('kpis', (
    with cl as (
      select p.id,
             exists (select 1 from purchases u where u.client_id = p.id and u.status = 'paid' and u.kind <> 'legacy' and u.price_sek > 0 and not v84_is_test_session(u.stripe_session_id)) paying,
             (p.is_coavira_plus or coalesce(p.coavira_plus_until > now(), false)) plus
      from profiles p where p.role = 'client'
    )
    select jsonb_build_object(
      'pts', (select jsonb_build_object(
                'total', count(*),
                'marketplace', count(*) filter (where is_pt_activated and is_published),
                'activated', count(*) filter (where is_pt_activated),
                'onboarding', count(*) filter (where not is_pt_activated),
                -- v84: PT:er som sålt minst ett riktigt paket (inte testköp eller pass från före v11).
                'selling', count(*) filter (where exists (select 1 from purchases u where u.trainer_id = trainers.id and u.status = 'paid' and u.kind <> 'legacy' and u.price_sek > 0 and not v84_is_test_session(u.stripe_session_id))))
              from trainers),
      'clients', (select jsonb_build_object(
                    'total', count(*),
                    'paying_pt', count(*) filter (where paying),
                    'plus', count(*) filter (where plus),
                    'free', count(*) filter (where not paying and not plus))
                  from cl)
    )
  ));

  return r;
end;
$$;
revoke all on function get_admin_crm_analytics(int) from public, anon;
grant execute on function get_admin_crm_analytics(int) to authenticated;
