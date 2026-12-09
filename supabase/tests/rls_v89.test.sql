-- v89: extra_burn_kcal i client_goals – standard 0, gränser 0–1000.
do $$
declare c text;
begin
  select column_default into c from information_schema.columns where table_name = 'client_goals' and column_name = 'extra_burn_kcal';
  if c is null or c <> '0' then raise exception 'extra_burn_kcal saknas eller har fel standardvärde: %', c; end if;
  if not exists (
    select 1 from pg_constraint where conrelid = 'client_goals'::regclass and pg_get_constraintdef(oid) ilike '%extra_burn_kcal%1000%'
  ) then raise exception 'gränsen 0–1000 för extra_burn_kcal saknas'; end if;
  raise notice 'ok   v89: extra_burn_kcal (standard 0, 0–1000)';
end $$;
