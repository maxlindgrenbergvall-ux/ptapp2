-- v89: extra rörelse per dag i klientens mål (det andra reglaget för en snabbare
-- viktnedgång). Kalorier per dag utöver aktivitetsnivån; 0 = ingen.
-- Befintliga rader får 0. RLS ärvs från client_goals (bara klienten själv skriver).
alter table client_goals
  add column if not exists extra_burn_kcal int not null default 0
    check (extra_burn_kcal between 0 and 1000);
