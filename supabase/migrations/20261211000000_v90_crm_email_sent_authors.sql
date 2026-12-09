-- v90: CRM – "Mailat" som snabbloggning (mejl skickat utanför CRM:et) och
-- namnet på den som skrev en anteckning eller loggade en händelse.

-- 1. Ny aktivitetstyp email_sent.
alter table crm_activities drop constraint if exists crm_activities_kind_check;
alter table crm_activities add constraint crm_activities_kind_check
  check (kind in ('dm_sent', 'email_sent', 'dm_reply', 'email_reply', 'call_booked', 'call_held', 'no_show', 'converted'));

-- 2. Författarens förnamn sparas på raden (CRM:et läser aldrig auth.users direkt).
alter table crm_notes add column if not exists author_name text check (author_name is null or char_length(author_name) <= 60);
alter table crm_activities add column if not exists author_name text check (author_name is null or char_length(author_name) <= 60);

-- Förnamn: full_name/name i användarens metadata, annars e-postens första del (max.lindgren@… → Max).
create or replace function crm_author_name(p_user uuid)
returns text
language sql
stable
security definer
set search_path = public, auth
as $$
  select left(initcap(split_part(coalesce(
           nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''),
           nullif(trim(u.raw_user_meta_data ->> 'name'), ''),
           regexp_replace(split_part(u.email, '@', 1), '[._+-].*$', '')
         ), ' ', 1)), 60)
  from auth.users u
  where u.id = p_user
$$;
revoke all on function crm_author_name(uuid) from public, anon, authenticated;

create or replace function crm_set_author_name()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  who uuid;
begin
  if tg_table_name = 'crm_notes' then
    who := coalesce(new.author_id, auth.uid());
  else
    who := coalesce(new.created_by, auth.uid());
  end if;
  -- Namnet sätts alltid av servern – ett skickat värde skrivs över.
  new.author_name := case when who is null then null else crm_author_name(who) end;
  return new;
end;
$$;
revoke all on function crm_set_author_name() from public, anon, authenticated;

drop trigger if exists crm_notes_author_name on crm_notes;
create trigger crm_notes_author_name before insert on crm_notes for each row execute function crm_set_author_name();
drop trigger if exists crm_activities_author_name on crm_activities;
create trigger crm_activities_author_name before insert on crm_activities for each row execute function crm_set_author_name();

-- 3. Befintliga anteckningar och händelser får namnet i efterhand.
update crm_notes set author_name = crm_author_name(author_id) where author_name is null and author_id is not null;
update crm_activities set author_name = crm_author_name(created_by) where author_name is null and created_by is not null;
