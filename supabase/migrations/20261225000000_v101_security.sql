-- v101: säkerhetsgenomgången. Kan köras om utan problem.
--
-- 1. Bilder i chatten: appen sparar bilagans sökväg i "path", men bildfiltret (v64)
--    läste bara "ref" och nekade därför alla bilder. Nu granskas den adress som
--    faktiskt visas ("path").
-- 2. Chattens filer: en PT ser bara filer i sin egen chatt med klienten, inte
--    filer som klienten har skickat till en annan PT.
-- 3. Väntelistan: gratismånaden kan lösas in en gång per konto (inte en gång till
--    efter byte av e-postadress).
-- 4. Omdömen får alltid skribentens riktiga förnamn och dagens datum.
-- 5. Meddelanden kan inte dateras framåt eller skapas som redan lästa.
-- 6. is_suspended() svarar bara om en själv (eller för administratörer).
-- 7. Index på främmande nycklar, så att raderingar och uppslag går snabbt.

-- ------------------------------------------------- 1. bilder i chatten ---
create or replace function guard_message_attachments()
returns trigger language plpgsql security definer set search_path = public, storage as $$
declare
  a jsonb;
  v_name text;
begin
  for a in select * from jsonb_array_elements(coalesce(new.attachments, '[]'::jsonb)) loop
    if coalesce(a->>'kind', '') = 'image' or coalesce(a->>'mime', '') ilike 'image/%' then
      -- Appen visar "path". Äldre klienter kan ha skickat "ref"; finns båda måste de peka på samma fil.
      v_name := coalesce(a->>'path', case when a->>'ref' like 'storage:chat-attachments/%'
        then substr(a->>'ref', char_length('storage:chat-attachments/') + 1) end, '');
      -- Filen ska ligga i den här chatten ({client_id}/…) och vara uppladdad av
      -- servern efter granskningen (service role sätter ingen ägare).
      if (a ? 'path' and a ? 'ref' and a->>'ref' is distinct from 'storage:chat-attachments/' || v_name)
         or split_part(v_name, '/', 1) <> new.client_id::text
         or not exists (
           select 1 from storage.objects o
            where o.bucket_id = 'chat-attachments'
              and o.name = v_name
              and (to_jsonb(o) ->> 'owner') is null
              and (to_jsonb(o) ->> 'owner_id') is null
         ) then
        raise exception 'Bilder i chatten måste laddas upp via appen (bildfiltret granskar dem)' using errcode = '42501';
      end if;
    end if;
  end loop;
  return new;
end;
$$;

-- -------------------------------------------------- 2. chattens filer ---
/**
 * Får den inloggade läsa filen {client_id}/{message_id}/{namn}? Klienten: allt i sin
 * egen mapp. PT: bara filer som hör till ett meddelande i den egna chatten. Kopplingen
 * går via meddelandets id, så ingen kan ge sig själv åtkomst genom att hänvisa till
 * en annan PT:s fil i ett eget meddelande.
 */
create or replace function can_read_chat_file(p_name text)
returns boolean language sql stable security definer set search_path = public as $$
  select split_part(p_name, '/', 1) = auth.uid()::text
    or (can_access_client(split_part(p_name, '/', 1)) and exists (
      select 1 from messages m
       where m.id::text = split_part(p_name, '/', 2)
         and m.client_id::text = split_part(p_name, '/', 1)
         and m.trainer_id = auth.uid()
    ));
$$;
revoke all on function can_read_chat_file(text) from public, anon;
grant execute on function can_read_chat_file(text) to authenticated;

drop policy if exists "chat-attachments: parties read" on storage.objects;
create policy "chat-attachments: parties read" on storage.objects for select to authenticated
  using (bucket_id = 'chat-attachments' and (
    can_read_chat_file(name)
    -- Den egna uppladdningen, innan meddelandet har sparats.
    or (owner = auth.uid() and can_access_client((storage.foldername(name))[1]))
  ));

-- ---------------------------------------------------- 3. väntelistan ---
create or replace function claim_waitlist_plus(p_user uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_days int;
begin
  -- Ett konto i taget: två samtidiga anrop kan inte båda hinna före spärren nedan.
  perform pg_advisory_xact_lock(hashtextextended('waitlist:' || p_user::text, 0));
  if exists (select 1 from waitlist where claimed_by = p_user) then return false; end if;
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

-- -------------------------------------------------------- 4. omdömen ---
create or replace function set_review_author()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Servern och SQL-editorn (auth.uid() är null) får ange namnet själva.
  if auth.uid() is not null then
    select coalesce(nullif(trim(p.first_name), ''), nullif(split_part(trim(p.full_name), ' ', 1), ''), 'Klient')
      into new.author_name from profiles p where p.id = auth.uid();
    new.created_at := now();
  end if;
  return new;
end;
$$;
revoke all on function set_review_author() from public, anon, authenticated;
drop trigger if exists reviews_author on reviews;
create trigger reviews_author before insert on reviews for each row execute function set_review_author();

-- --------------------------------------------------- 5. meddelanden ---
create or replace function normalize_message_times()
returns trigger language plpgsql set search_path = public as $$
begin
  -- Äldre tider är tillåtna: meddelanden som skrivits offline skickas i efterhand.
  if auth.uid() is not null then
    new.sent_at := least(coalesce(new.sent_at, now()), now());
    new.read_at := null;
  end if;
  return new;
end;
$$;
drop trigger if exists messages_times on messages;
create trigger messages_times before insert on messages for each row execute function normalize_message_times();

-- -------------------------------------------------- 6. avstängningar ---
create or replace function is_suspended(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select p.suspended_at is not null and (p.suspended_until is null or p.suspended_until > now())
      from profiles p where p.id = p_user
       and (auth.uid() is null or auth.uid() = p_user or is_admin())
  ), false);
$$;

-- ---------------------------------------------------------- 7. index ---
create index if not exists account_actions_created_by_fk_idx on account_actions (created_by) where created_by is not null;
create index if not exists calendar_events_cancelled_by_fk_idx on calendar_events (cancelled_by) where cancelled_by is not null;
create index if not exists calendar_events_created_by_fk_idx on calendar_events (created_by) where created_by is not null;
create index if not exists calendar_events_workout_id_fk_idx on calendar_events (workout_id) where workout_id is not null;
create index if not exists cart_items_service_id_fk_idx on cart_items (service_id);
create index if not exists cart_items_trainer_id_fk_idx on cart_items (trainer_id);
create index if not exists client_exercise_aliases_exercise_id_fk_idx on client_exercise_aliases (exercise_id);
create index if not exists client_exercise_aliases_trainer_id_fk_idx on client_exercise_aliases (trainer_id);
create index if not exists client_splits_assigned_by_fk_idx on client_splits (assigned_by) where assigned_by is not null;
create index if not exists client_splits_current_workout_id_fk_idx on client_splits (current_workout_id) where current_workout_id is not null;
create index if not exists content_reports_handled_by_fk_idx on content_reports (handled_by) where handled_by is not null;
create index if not exists content_reports_message_id_fk_idx on content_reports (message_id) where message_id is not null;
create index if not exists content_reports_reported_user_id_fk_idx on content_reports (reported_user_id);
create index if not exists content_reports_reporter_id_fk_idx on content_reports (reporter_id);
create index if not exists crm_activities_created_by_fk_idx on crm_activities (created_by) where created_by is not null;
create index if not exists crm_costs_created_by_fk_idx on crm_costs (created_by) where created_by is not null;
create index if not exists crm_email_logs_approved_by_fk_idx on crm_email_logs (approved_by) where approved_by is not null;
create index if not exists crm_email_logs_created_by_fk_idx on crm_email_logs (created_by) where created_by is not null;
create index if not exists crm_email_logs_template_id_fk_idx on crm_email_logs (template_id) where template_id is not null;
create index if not exists crm_leads_converted_user_id_fk_idx on crm_leads (converted_user_id) where converted_user_id is not null;
create index if not exists crm_leads_created_by_fk_idx on crm_leads (created_by) where created_by is not null;
create index if not exists crm_leads_meeting_booked_by_fk_idx on crm_leads (meeting_booked_by) where meeting_booked_by is not null;
create index if not exists crm_notes_author_id_fk_idx on crm_notes (author_id) where author_id is not null;
create index if not exists crm_prospect_jobs_created_by_fk_idx on crm_prospect_jobs (created_by) where created_by is not null;
create index if not exists crm_status_changes_changed_by_fk_idx on crm_status_changes (changed_by) where changed_by is not null;
create index if not exists crm_status_changes_lead_id_fk_idx on crm_status_changes (lead_id);
create index if not exists exercises_owner_id_fk_idx on exercises (owner_id) where owner_id is not null;
create index if not exists food_entries_library_recipe_id_fk_idx on food_entries (library_recipe_id) where library_recipe_id is not null;
create index if not exists food_entries_product_id_fk_idx on food_entries (product_id) where product_id is not null;
create index if not exists food_entries_recipe_id_fk_idx on food_entries (recipe_id) where recipe_id is not null;
create index if not exists messages_sender_id_fk_idx on messages (sender_id);
create index if not exists messages_trainer_id_fk_idx on messages (trainer_id) where trainer_id is not null;
create index if not exists messages_workout_id_fk_idx on messages (workout_id) where workout_id is not null;
create index if not exists moderation_events_user_id_fk_idx on moderation_events (user_id) where user_id is not null;
create index if not exists notifications_actor_id_fk_idx on notifications (actor_id) where actor_id is not null;
create index if not exists notifications_event_id_fk_idx on notifications (event_id) where event_id is not null;
create index if not exists nutrition_plans_trainer_id_fk_idx on nutrition_plans (trainer_id);
create index if not exists plus_purchases_plan_id_fk_idx on plus_purchases (plan_id) where plan_id is not null;
create index if not exists profiles_referred_by_fk_idx on profiles (referred_by) where referred_by is not null;
create index if not exists pt_invites_used_by_fk_idx on pt_invites (used_by) where used_by is not null;
create index if not exists purchases_service_id_fk_idx on purchases (service_id) where service_id is not null;
create index if not exists reviews_author_id_fk_idx on reviews (author_id) where author_id is not null;
create index if not exists scheduled_workouts_template_id_fk_idx on scheduled_workouts (template_id) where template_id is not null;
create index if not exists scheduled_workouts_trainer_id_fk_idx on scheduled_workouts (trainer_id) where trainer_id is not null;
create index if not exists scheduled_workouts_verified_by_fk_idx on scheduled_workouts (verified_by) where verified_by is not null;
create index if not exists trainer_offers_trainer_id_fk_idx on trainer_offers (trainer_id);
create index if not exists trainer_wellness_verifications_reviewed_by_fk_idx on trainer_wellness_verifications (reviewed_by) where reviewed_by is not null;
create index if not exists workout_templates_trainer_id_fk_idx on workout_templates (trainer_id) where trainer_id is not null;
