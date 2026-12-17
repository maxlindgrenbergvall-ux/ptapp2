# Coavira – PT- och träningsplattform

Kopplar ihop personliga tränare (PT) och klienter. Appen körs i ett av två lägen:

| Läge | När | Data |
|---|---|---|
| **Supabase** | `NEXT_PUBLIC_SUPABASE_URL` och `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` är satta | Riktiga konton (e-post/lösenord), Postgres med RLS, realtid |
| **Demo** | Variablerna saknas | Mockdata i webbläsaren, inloggad som Sara (`/klient`) eller Elin (`/pt`) |

```bash
npm install
cp .env.example .env.local   # fyll i, eller hoppa över för demoläge
npm run dev                  # http://localhost:3000
```

## Sätta upp Supabase

1. Skapa ett projekt på supabase.com i **EU-region** (t.ex. *North EU (Stockholm)*).
2. Kör migrationerna i ordning och sedan seed-filen (SQL Editor, eller `supabase link` + `supabase db push`):
   1. `supabase/migrations/20261014000000_init.sql`
   2. `supabase/migrations/20261015000000_v2_media_trackers_calls.sql`. Den lägger till profilbild, coaching-typ, bilagor, trackers, wearables, Storage-buckets och regler för samtal.
   3. `supabase/migrations/20261016000000_v3_food_products_aliases.sql`. Den lägger till livsmedelsprodukter (streckkod och egna), gram och streckkod på matposter, övningsnamn per klient och det uppdaterade övningsbiblioteket.
   4. `supabase/migrations/20261017000000_v4_calendar.sql`. Den ersätter `bookings` och `trainer_availability` med en tvåvägskalender (`calendar_events`) och återkommande tillgänglighet (`availability_rules`). Befintliga bokningar och tider flyttas över automatiskt.
   5. `supabase/migrations/20261018000000_v5_reschedule_notifications_offers.sql`. Den lägger till ombokning av preliminära pass (`awaiting`, `previous_start/end`), aviseringar (`notifications`, skapas av en trigger) och PT-erbjudanden (`trainer_offers`).
   6. `supabase/migrations/20261019000000_v6_auth_onboarding_no_free.sql`. Den lägger till registrering med telefonnummer, välkomststeget (`complete_onboarding`) och regler mot gratispass.
   7. `supabase/migrations/20261020000000_v7_admin_created_trainers.sql`. Den gör att PT-konton bara kan skapas av en admin (rollen läses från `app_metadata`) och lägger till `admin_make_trainer()`.
   8. `supabase/migrations/20261021000000_v8_trainers_email_only.sql`. Den gör att PT-konton inte kan kopplas till Apple eller Google.
   9. `supabase/migrations/20261022000000_v9_swedish_food_products.sql`. Den lägger till enhet (g/ml), bild och svensk marknad på produkter och enhet på matposter.
   10. `supabase/migrations/20261023000000_v10_calendar_feeds.sql`. Den lägger till kalenderlänkar (iCal) för synk med Google, Outlook och Apple.
   11. `supabase/migrations/20261024000000_v11_services_purchases_nutrition.sql`. Den lägger till tjänster, köp och betalning, passgräns, kostlås, recept och låsta certifikat. Befintliga klienter får ett köp för det som redan är schemalagt.
   12. `supabase/migrations/20261025000000_v12_multi_pt_interests.sql`. Den lägger till flera PT:er per klient, Lämna PT, ett aktivt kostschema, PT-utbud (träning/kost), intressen och mätpunkter.
   13. `supabase/migrations/20261026000000_v13_own_workouts_verify_avatar.sql`. Den lägger till klientens egna pass, PT:ns klarmarkering, program kopplade till bokade pass, profilbild för klienter och "Dagens kost" i realtid.
   14. `supabase/migrations/20261027000000_v14_fixes_rules.sql`. Den rättar RLS-felet vid profilbildsuppladdning, kost-PT-flaggan, spärrar genomförda pass i förtid, kräver vikter vid klarmarkering och låser samtal utan köp eller bokat pass.
   15. `supabase/migrations/20261028000000_v15_push_tokens.sql`. Den lägger till push-tokens för mobilappen (`push_tokens`, `register_push_token`, `unregister_push_token`).
   16. `supabase/migrations/20261029000000_v16_cart_boost.sql`. Den lägger till varukorgen (`cart_items`, `abandoned_carts`, `mark_cart_reminded`) och PT Boost (`trainer_boosts`, `trainers.boosted_until`, `create_boost_checkout`, `mark_boost_paid`, `mark_boost_refunded`).
   17. `supabase/migrations/20261030000000_v17_quantity_service_fee.sql`. Den lägger till antal enstaka pass (varukorg och köp), serviceavgiften 7 % (`checkout_fees`, `service_fee_sek`) och härdar RLS-hjälpfunktionerna inför öppen registrering.
   18. `supabase/migrations/20261031000000_v18_plus_referrals.sql`. Den lägger till Coavira Plus (`profiles.is_coavira_plus`, `coavira_plus_until`, `plus_plans`, `plus_purchases`), inbjudningskoder (`profiles.referral_code`) och inbjudningar (`referrals`, `redeem_referral`). Den döljer också andras kod och Plus-status med kolumnrättigheter på `profiles`.
   19. `supabase/migrations/20261101000000_v19_custom_exercises_pt_invites.sql`. Den lägger till egna övningar (`custom_exercises`), PT:ns koder till befintliga klienter (`pt_invites`, `create_pt_invite`, `redeem_pt_invite`), kundursprung på relationen (`coaching_relationships.acquisition_type`) och serviceavgiften 5 % / 10 % i `create_checkout`.
   20. `supabase/migrations/20261102000000_v20_launch_account_deletion.sql`. Den rättar kontoraderingen för konton som bjudit in någon (v18), avidentifierar omdömen och aviseringar när ett konto raderas och sparar när villkoren godkändes (`profiles.terms_accepted_at`).
   21. `supabase/migrations/20261103000000_v21_store_purchases.sql`. Den lägger till köp i appen via App Store/RevenueCat (`profiles.store_plus_until`, `store_transactions`, `apply_store_plus`, `apply_store_boost`, `revoke_store_boost`) och sätter webbpriset för Coavira Plus till 49 kr / 30 dagar.
   22. `supabase/migrations/20261104000000_v22_stripe_connect.sql`. Den lägger till Stripe Connect och den obligatoriska PT-onboardingen (`trainers.stripe_onboarding_complete`, den privata tabellen `trainer_payout_accounts`, `apply_stripe_account`, `admin_mark_pt_onboarded`). **Publicerade PT-profiler döljs tills PT:n kopplat Stripe och visas sedan automatiskt igen.**
   23. `supabase/migrations/20261105000000_v23_security_hardening.sql`. Säkerhetsgranskningen: hälsodata kräver samtycke även via API:t, relationsfrågorna svarar bara parterna, TRUNCATE m.fl. tas bort för anon/authenticated och tabellen `rate_limits` med `hit_rate_limit()` (bara servern).
   24. `supabase/migrations/20261106000000_v24_training_recipes.sql`. Engelska övningsnamn (Romanian Deadlift, Bench Press …), klienten får ändra ordningen på övningar i PT:ns pass, `edit_completed_workout()` för att redigera genomförda pass, låsta set efter PT:ns klarmarkering och klientens recept (`client_recipes`, `servings`).
   25. `supabase/migrations/20261107000000_v25_recipe_import_favorites.sql`. Receptimport och favoriter: nya fält på `client_recipes` (`goal_types`, `image_url`, `source_url`, `steps`, `total_minutes`, `nutrition`, `macros_source`), tabellen `user_favorite_recipes` (RLS: `auth.uid() = user_id`) och måltid/recept på `food_entries` (`meal_type`, `recipe_id`).
   26. `supabase/migrations/20261108000000_v26_recipe_library.sql`. Coaviras färdiga receptbibliotek (`library_recipes`, 40 recept med makron, bilder, tid, metriska ingredienser och steg – läsbart för inloggade, ingen kan skriva), favoriter för både biblioteks- och egna recept och `food_entries.library_recipe_id`. Kan köras om.
   27. `supabase/migrations/20261109000000_v27_recipe_photos.sql`. Tar bort de illustrerade receptbilderna och skapar bucketen `recipe-images` (publik läsning, max 2 MB) för riktiga matfoton.
   28. `supabase/migrations/20261110000000_v28_recipe_photos.sql`. Riktiga matfoton (Pexels) för 34 av 40 biblioteksrecept. Skriver inte över foton som laddats upp till Storage.
   29. `supabase/migrations/20261111000000_v29_moderation_mealprep_templates.sql`. Bildfiltret (tabellen `moderation_events`, inga direkta bilduppladdningar till `avatars`/`chat-attachments`), receptkategorin `meal_prep` med hela biblioteket (44 recept) och klienternas passmallar (`workout_templates.client_id`).
   30. `supabase/migrations/20261112000000_v30_client_goals.sql`. Klientens mål, mått, takt (reglaget) och kalorimål från intro-flödet (`client_goals`, RLS: klienten själv, aktiva PT:er läser).
   31. `supabase/migrations/20261113000000_v31_onboarding_roles.sql`. Nytt intro-flöde för alla. Migrationen gör följande:
       - Sätter `onboarding_completed = false` för **alla** konton och speglar flaggan i JWT:n.
       - **Loggar ut alla** genom att tömma `auth.sessions` och `auth.refresh_tokens`.
       - Lägger till förnamn och efternamn, `legal_acceptances` och profilbilder som bara får ligga i den egna Storage-mappen.
       - Lägger till RPC-funktionerna `save_profile_step`, `accept_legal_documents`, `finish_onboarding` och `my_onboarding_status`.
   32. `supabase/migrations/20261114000000_v32_training_activity.sql`. Träning och aktivitet: extra set och egna övningar (`"extra": true`) i PT:ns pass under passet, målet `bodybuilding` i `client_goals`, `strava` i `wearable_provider`, tabellerna `activity_logs` (pass från Strava, Apple Hälsa, Health Connect) och `activity_days` (dagssummor från telefonen) med RLS. Stravas pass raderas när kopplingen tas bort.
   33. `supabase/migrations/20261115000000_v34_user_agreement_marketing.sql`. Ett sammanslaget användaravtal i intro-flödet (`accept_user_agreement`, krävs nu även för klienter i `finish_onboarding`) och samtycke till nyhetsbrev (`profiles.marketing_consent(_at)`, loggen `consent_events`, `set_marketing_consent`). Befintliga konton som redan är klara påverkas inte.
   34. `supabase/migrations/20261116000000_v36_marketing_prompt.sql`. Kräver v34. Lägger till `profiles.marketing_choice_at` (när användaren valt ja eller nej) och `marketing_choice_needed` i `my_onboarding_status()`. `set_marketing_consent(p_granted, p_source)` tar nu också källan `prompt`, och svaret i pop-upen loggas i `consent_events`.
   35. `supabase/seed.sql`
3. **Authentication → URL Configuration** (annars hamnar bekräftelselänkar på startsidan utan inloggning):
   - *Site URL*: appens adress, `https://ptapp2.vercel.app` (se "Domäner" nedan). Inte landningssidan, localhost eller en Vercel-förhandsadress.
   - *Redirect URLs*: `https://ptapp2.vercel.app/**`, `https://*-<ert-vercel-team>.vercel.app/**` (förhandsversioner), `com.coavira.app://**` (mobilappen) och `http://localhost:3000/**`.
   - **Authentication → Emails → Templates**: klistra in Coaviras sex mallar från `supabase/templates/`. Tabellen i [`supabase/templates/README.md`](supabase/templates/README.md) visar vilken fil och ämnesrad som hör till *Confirm sign up*, *Invite user*, *Magic link or OTP*, *Change email address*, *Reset password* och *Reauthentication*. Du kan också köra `SUPABASE_ACCESS_TOKEN=… SUPABASE_PROJECT_REF=… node scripts/push-email-templates.mjs`, som bara ändrar mallarna.
     Länkarna går till `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=…`. Då loggas användaren in direkt och hamnar i appen, även om länken öppnas på en annan enhet eller i mejlappens webbläsare.
4. **Authentication → Providers → Apple och Google** (för "Fortsätt med Apple/Google"):
   - **Google:** skapa ett OAuth-klient-id (typ *Web*) i Google Cloud Console med redirect-URI `https://<projekt>.supabase.co/auth/v1/callback`, och klistra in Client ID och Secret i Supabase.
   - **Apple:** skapa ett *Services ID* med *Sign in with Apple* och samma return-URL, och en nyckel (.p8). Fyll i Services ID, Team ID, Key ID och nyckeln i Supabase.
   - Appen skickar tillbaka användaren till `/auth/callback`, och nya konton hamnar i välkomststeget. Är en leverantör inte aktiverad visas ett tydligt felmeddelande.
5. **Authentication → Providers → Email**: ha *Confirm email* påslaget i produktion.
   Sätt minsta lösenordslängd till 8 och slå gärna på *Leaked password protection*.
6. Kopiera *Project URL* och *Publishable key* (Project Settings → API) till `.env.local`.
   **Service role-nyckeln ska aldrig in i appen.**
7. **Skapa PT-konton (bara admin, bara e-post).** PT:er kan inte registrera sig själva. Ni registrerar bara deras e-postadress, och PT:n väljer sitt eget lösenord. Välj ett av två sätt:
   - Kör `SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… node scripts/create-trainer.mjs pt@exempel.se "Namn" [telefon]` lokalt. Det skapar ett bekräftat konto **utan lösenord** med `app_metadata.role = "trainer"`.
   - I Dashboard: välj **Authentication → Add user** (e-post, *Auto Confirm*, valfritt engångslösenord som aldrig delas) och kör sedan `select admin_make_trainer('pt@exempel.se', 'Namn', '070…');` i SQL Editor.

   Säg till PT:n att gå till `/logga-in/pt` och trycka på **Välj lösenord** (*Glömt lösenordet?*). Hen anger sin e-post, öppnar länken i mejlet och väljer ett eget lösenord. Därefter loggar PT:n in med e-post och lösenord och går igenom den obligatoriska onboardingen (`/pt/onboarding`, v22): profil och utbetalningar via Stripe. Sedan lägger PT:n in tjänster under **Min profil** och publicerar. PT-konton kan **inte** logga in med Apple eller Google.
8. **Betalning (Stripe)**, krävs för att klienter ska kunna köpa pass:
   - Sätt serverhemligheterna `STRIPE_SECRET_KEY` (sk_live_… eller sk_test_…), `STRIPE_WEBHOOK_SECRET` (whsec_…) och `SUPABASE_SERVICE_ROLE_KEY` i Vercel. Ingen av dem får ha prefixet `NEXT_PUBLIC_`.
   - I Stripe, under **Developers → Webhooks**, lägg till `https://<domän>/api/stripe/webhook` med händelserna `checkout.session.completed`, `checkout.session.async_payment_succeeded` och `charge.refunded`.
   - Samma webhook hanterar PT Boost (`metadata.kind = "boost"`); inga extra händelser behövs.
   - **Stripe Connect (v22):** aktivera Connect i Stripe (*Connect → Get started*, plattform/marknadsplats, Sverige). Lägg till samma endpoint en gång till under **Developers → Webhooks → Add endpoint → "Events on Connected accounts"** med händelsen `account.updated`, och sätt dess hemlighet som `STRIPE_CONNECT_WEBHOOK_SECRET` i Vercel.
   - Utan Stripe-nycklar visar kassan "Kortbetalning är inte aktiverad än". En betalning utanför appen (t.ex. Swish) kan registreras manuellt i SQL Editor med `select mark_checkout_paid('<checkout_id>', null, null, null);`.
   - Verifierade certifikat läggs in av admin: `select admin_set_certifications('pt@exempel.se', array['Licensierad PT']);`.
9. Valfritt:
   - **Wearables:** sätt `SUPABASE_SERVICE_ROLE_KEY` som serverhemlighet i Vercel. Lägg också till `FITBIT_CLIENT_ID` och `FITBIT_CLIENT_SECRET` från dev.fitbit.com, med callback `https://<domän>/api/wearables/fitbit/callback`. Utan Fitbit-nycklar kopplas en mock-enhet i utveckling (eller med `WEARABLES_MOCK=1`). I produktion skapas aldrig falsk data; då visas att källan inte är aktiverad än.
   - **Samtal:** under *Realtime → Settings*, stäng av *Allow public access*, så att bara privata kanaler med RLS används. Behöver ni fungera bakom strikta brandväggar eller på vissa mobilnät, ange en TURN-server i `NEXT_PUBLIC_ICE_SERVERS`.

### Flödet

1. Startsidan är inloggning och registrering för klienter: *Fortsätt med Apple*, *Fortsätt med Google*, *Registrera dig* (e-post, telefonnummer och lösenord) eller *Logga in*. I välkomststeget (`/valkommen`) bekräftar klienten namn och telefon och lämnar samtycke till hälsodata, som sparas på profilen. PT:er registrerar sig inte. De får ett konto av Coavira och loggar in på `/logga-in/pt` med bara e-post och lösenord.
2. Klienten hittar en PT, väljer en ledig tid och skickar en bokningsförfrågan
   (status *pending*). Första bokningen skapar också en relation med status *pending*.
3. PT:n accepterar förfrågan i kalendern. Passet blir *confirmed* och syns direkt
   hos båda, och en ny klient aktiveras. Först då kan PT:n se klientens
   hälsodata och lägga upp pass och kost.
4. Klienten loggar sina pass, även offline. PT:n ser loggade set i realtid och ger
   feedback i chatten.

## Funktioner

**PT-panel (`/pt`)**
- Översikt: nyckeltal, klientlista med status, senaste och nästa pass och följsamhet (4 v),
  "Behöver uppmärksamhet" (nya klienter, inaktiva klienter, kommentarer på pass) och bokningsförfrågningar.
- Klientdetalj: vikt-, styrke- (tyngsta set) och frekvensgrafer, passhistorik med loggade set,
  feedback kopplad till ett pass, schemaläggning av pass, kostschema och chatt.
- Passbyggare: mallar, övningsbank med sök och muskelgruppsfilter, dra och släpp för ordning
  (fungerar även med tangentbord), set/reps/kg/vila/RPE, instruktioner och videolänk, tilldelning till flera datum.
- Kostbyggare: makromål med förval, kontroll av kcal mot makron, måltider från en livsmedelsbas och dagssumma mot målen.
- Meddelanden: en tråd per klient med olästräknare.
- Min profil: stad, inriktningar, pris, presentation, lediga tider och publicering i sökningen.

**Klientapp (`/klient`)**
- Idag: veckoremsa, dagens pass och dagens kost där varje måltid bockas av med ett tryck.
- Träningslogg: set förifylls i ordningen förra setet → förra passet → PT:ns mål, så ett set
  loggas normalt med **ett tryck**. Steg om 2,5 kg och 1 rep, vilotimer som startar automatiskt,
  nästa övning öppnas automatiskt och snabbkommentarer när passet avslutas. Allt sparas direkt.
- Hitta PT: filter på inriktning (flerval), pris, stad och distans, samt sortering på
  matchning, betyg, pris eller tidigast lediga tid. Profil med omdömen och bokning via kalender.
- Framsteg: styrka, vikt (med loggning), träningsfrekvens, historik och dataexport (JSON).

## Versionshistorik

Vad som är nytt i varje version (v2 till idag) står i [CHANGELOG.md](CHANGELOG.md), nyast först.

## Landningssidan (/)

Landningssidan på `coavira.fit` leder bara till nedladdning (App Store och Google Play) och har inga inloggnings-, registrerings- eller portallänkar. Appen och webbportalen ligger på `ptapp2.vercel.app` och börjar på `/kom-igang` (se "Domäner" nedan).

| Fil | Innehåll |
|---|---|
| `store-badges.tsx` | App Store-/Google Play-brickor ("Hämta i App Store", "Ladda ned på Google Play"), sidans primära CTA. Med `NEXT_PUBLIC_APP_STORE_URL` / `NEXT_PUBLIC_PLAY_STORE_URL` länkar de till butiken, annars öppnas en "Släpps snart"-ruta (med PT-ansökan och kontakt). |
| `nav.tsx` | Fast meny som blir glas vid scroll, ankarlänkar, "Ladda ned" (scrollar till brickorna) och mobilmeny med brickorna |
| `hero.tsx` | Rubrik med ord-för-ord-animation, butiksbrickor, 3D-telefon med "Dagens kost" och "Schemalagda pass", brickor, och en stilla faktarad med appens kärna (träningssplits, hälsosynk, chatt och videosamtal, verifierade PT:er) |
| `bento.tsx` | Funktioner (#funktioner): PT ↔ klient, kostschema med appens riktiga enhetslogik, kalendersynk och passgräns, verifierade PT:er, betalning och hälsosynk – Apple Hälsa, Health Connect och Strava (de två sista bara från md) |
| `goals.tsx` | "Vad vill du uppnå?" (#mal): välj mål ur `INTERESTS` och se Framsteg-vyn byggas om |
| `chat-showcase.tsx` | Chatt och samtal (#kommunikation): missat samtal, demo-videosamtal med flyttbar kameraruta |
| `pricing.tsx` | Priser (#priser): appen 0 kr, exempel på PT-tjänster med mersälj av kostcoaching, PT-ansökan |
| `final-cta.tsx` | Avslutande CTA (#ladda-ned) med butiksbrickor och en horisont som följer scrollen, och sidfot med Support, Sekretesspolicy, Användarvillkor och Kontakt |
| `primitives.tsx` | Gemensamt: rörelsekurvan `EASE`, Reveal/Stagger, GlassCard, SpotlightCard (ljus vid pekaren), ScrollRise (scrollkopplad telefon), PhoneFrame, FloatingBadge |

- **När apparna publiceras:** sätt `NEXT_PUBLIC_APP_STORE_URL` (t.ex. `https://apps.apple.com/se/app/coavira/id…`) och `NEXT_PUBLIC_PLAY_STORE_URL` (`https://play.google.com/store/apps/details?id=com.coavira.app`) i Vercel och bygg om. Brickorna länkar då direkt till butikerna. `NEXT_PUBLIC_APP_STORE_ID` aktiverar dessutom Safaris Smart App Banner.
- **Officiella brickor:** brickorna är ritade i App Store-/Google Play-stil. Apple och Google kräver att man använder deras officiella badge-grafik (Apple Marketing Guidelines, Google Play badge-generatorn). Byt till de officiella SVG-filerna innan lansering.
- **Sidor som butikerna kräver:** `/support` (Support URL), `/integritet` (Privacy Policy) och `/villkor` (Terms). Integritet och villkor är utkast som ska granskas juridiskt.
- **E-post:** `support@coavira.fit`, `kontakt@coavira.fit` och `certifiering@coavira.fit` (`src/lib/brand.ts`). Brevlådorna måste finnas.
- **Tema och animationer:** alltid mörkt (`.landing` i `globals.css`) och framer-motion 13.5.1. `MotionConfig reducedMotion="user"`.
- **Palett (v45, strikt):** bakgrund `#131916`, text `#f9fbf8`, accent `#84cc16`. Ytor (kort `#1a221e`, popover `#1f2823`) är bakgrunden ett steg ljusare och dämpad text (`#a3aba6`, 7,6:1) är textfärgen nedtonad. Inga gradienter i rubriker och inga andra kulörer. Undantag: appens egna färger inne i mockuperna (makrofärgerna, "missat samtal") och butikernas logotyper.
- **Rörelse (v45):** en enda kurva (`EASE` = `--landing-ease`, `cubic-bezier(0.22, 1, 0.36, 1)`), bara `transform` och `opacity`. Saker tonar in och glider på plats en gång (0,8 s, 20 px). Ingenting svävar, pulserar eller snurrar som dekor: bort med rutnät, norrsken, stjärnor, roterande ringar, pulserande sken, rullande faktaband, 3D-lutande kort och konfetti (canvas). Det som fortfarande rör sig visar något: demoerna (synk, skanning, samtal) och svar på det besökaren gör. Hover: korten lyfter 2–4 px och får ett svagt neutralt ljus vid pekaren.
- **Prestanda (regler för nya animationer):**
  - Inga ändlösa loopar som dekor. De få som finns inne i demoerna görs i CSS (`landing-float`, `bento-travel` i `globals.css`, Tailwinds `animate-ping`/`animate-bounce`), aldrig med framer-motion `repeat: Infinity`. De animerar bara `transform`/`opacity` och stängs av med "minska rörelse".
  - Inga canvas-element.
  - Inga `filter: blur()`-sken: använd radiella gradienter (`GlowOrb`). `backdrop-blur` bara från `md:` (stängs dessutom av för allt under `.landing` på telefoner).
  - `whileInView` alltid med `viewport={{ once: true }}`. Scroll-parallax och `ScrollRise` (`useScroll`) monteras bara från md, så att telefoner inte har några scroll-lyssnare som mäter layout. Scrollkopplade element har viloläget som utgångspunkt (det servern skickar), så att de står rätt med "minska rörelse" och utan JavaScript.
  - `transform-gpu`/`will-change-transform` bara på element som rör sig hela tiden. Engångsanimationer i CSS använder `fill-mode-backwards`, så att inga lager blir kvar.
  - Mobil: sekundära block döljs under md (`hidden md:block`), sektioner har `py-12` på mobil.
  - Mät med `BASE_URL=http://localhost:3000 node e2e/landing-perf.mjs` (390×844, CPU strypt 4×): sektionshöjder, huvudtråden i vila och bildrutetider vid scroll.
  - Mätning v45 mot föregående version (samma skript, samma maskin): animationer som går i vila på fem ställen på sidan 6/3/1/1/2 → 1/1/0/0/0, scroll på nyladdad sida p95 35,3 → 30,8 ms och bildrutor över 33 ms 15 → 8, scroll på uppvärmd sida p95 28,3 → 23,7 ms. Mobilsidan blev 190 px längre (8 914 → 9 104 px), mest för att faktaraden under hjälten är två rader i stället för ett rullande band.
- **Fakta:** inga påhittade siffror, betyg eller avgifter. "0 kr" gäller appen och kontot, och inga gratispass utlovas (kontrolleras i `e2e/landing.test.mjs`).

## SEO och Google Analytics (coavira.fit)

- **Metadata** (`src/lib/seo.ts`, `src/app/page.tsx`): titel, beskrivning, nyckelord, kanonisk adress `https://coavira.fit`, `robots: index, follow`, Open Graph och Twitter-kort (`summary_large_image`).
- **Delningsbild:** `public/og-image.png` (1200×630) visar appens riktiga hemskärm. Skapa om den när hero ändras: starta sidan och kör `BASE_URL=http://localhost:3000 node scripts/og-image.mjs`.
- **Strukturerad data (JSON-LD):** `Organization`, `WebSite` och `MobileApplication` (iOS och Android, gratis, `HealthApplication`). När `NEXT_PUBLIC_APP_STORE_URL`/`NEXT_PUBLIC_PLAY_STORE_URL` sätts läggs butikslänkarna till och tillgängligheten blir `InStock`. Inga betyg eller recensioner förrän det finns riktiga. Testa med [Rich Results Test](https://search.google.com/test/rich-results).
- **robots.txt/sitemap.xml:** `src/app/robots.ts` (Allow: /, stänger appen, API och inloggningen) och `src/app/sitemap.ts` (de fyra publika sidorna med `lastmod` = `LAST_UPDATED` i `src/lib/seo.ts`). Skicka in `https://coavira.fit/sitemap.xml` i Google Search Console.
- **Cookie-ruta och Google Analytics 4** (`G-23NXJ2VS0B`, kan ändras med `NEXT_PUBLIC_GA_ID`): `src/components/cookie-banner.tsx`, `src/components/google-analytics.tsx` och samtyckeslogiken i `src/lib/consent.ts`, monterade i `src/app/layout.tsx`:
  - Bara på `coavira.fit`/`www.coavira.fit`: aldrig i appen/webbportalen (`ptapp2.vercel.app`), i mobilappen, på localhost eller i förhandsversioner.
  - "Godkänn alla" sparar `coavira_cookie_consent = "granted"` i localStorage och startar GA4 direkt (utan omladdning). "Endast nödvändiga" sparar `"denied"` och GA4 laddas aldrig. Knapparna är lika stora och lika tydliga (LEK/GDPR, IMY). Finns ett sparat val visas rutan inte igen; valet ändras via "Cookie-inställningar" i sidfoten eller på `/integritet#cookies`.
  - `next/script` med `afterInteractive` (påverkar inte första renderingen). Inga annonsfunktioner: `ad_*` nekas och Google signals är avstängt. Vid återkallat samtycke tas `_ga`-cookies bort.
  - Testas i `e2e/seo.test.mjs` (även att ingen GA-kod laddas före samtycke).

## Domäner: coavira.fit (landningssidan) och ptapp2.vercel.app (appen)

Samma Vercel-projekt och samma bygge svarar på båda adresserna. `src/proxy.ts` delar upp trafiken efter värdnamn (`hostRoute` i `src/lib/site.ts`):

| Värd | Visar | Omdirigeringar |
|---|---|---|
| `coavira.fit`, `www.coavira.fit` (`SITE_URL`) | Bara landningssidan: `/`, `/support`, `/integritet`, `/villkor` | Alla app-sidor (`/kom-igang`, `/logga-in`, `/klient/…`, `/pt/…`, `/auth/…`) och e-postlänkar med `?code`/`?token_hash` → samma sökväg på appens domän (307) |
| `ptapp2.vercel.app` (`APP_URL`) | Appen/webbportalen. `X-Robots-Tag: noindex` (syns inte i Google) | `/` → `/kom-igang`; inloggade skickas vidare till sin startsida |
| Övriga (localhost, förhandsversioner) | Båda delarna | Inga |

- **Fungerar på båda domänerna utan omdirigering:** `/api/*` (Stripe-webhook, kalenderprenumerationer, wearables), `/.well-known/*`, `robots.txt`, `sitemap.xml`, ikoner och delningsbilder. POST omdirigeras aldrig.
- **Mobilappen** laddar `APP_URL`. Äldre byggen som laddar `coavira.fit` (user agent `CoaviraApp`) fungerar som förut.
- **Byta appdomän** (t.ex. `app.coavira.fit`): lägg till domänen i Vercel, sätt `NEXT_PUBLIC_APP_URL` och repo-variabeln `APP_URL`, och bygg om webben och apparna.

1. **Vercel → Project → Settings → Domains:** lägg till `coavira.fit` och `www.coavira.fit` (välj en som primär och låt den andra omdirigera dit). `ptapp2.vercel.app` finns kvar som produktionsadress.
2. **DNS hos domänleverantören** (Vercel visar exakta värden när domänen läggs till):

   | Typ | Namn | Värde |
   |---|---|---|
   | A | `@` (coavira.fit) | `76.76.21.21` |
   | CNAME | `www` | `cname.vercel-dns.com` (eller det projektspecifika värde Vercel visar) |

   - Ta bort gamla A/AAAA-poster för `@` och `www` som pekar någon annanstans. **Behåll MX- och TXT-poster** för e-post.
   - Har domänen CAA-poster: lägg till `0 issue "letsencrypt.org"` så att Vercel kan utfärda certifikatet.
3. **Vercel → Settings → Environment Variables:** inget krävs (standardvärdena är `https://coavira.fit` och `https://ptapp2.vercel.app`). Vill ni sätta dem uttryckligen: `NEXT_PUBLIC_SITE_URL=https://coavira.fit` och `NEXT_PUBLIC_APP_URL=https://ptapp2.vercel.app`, och bygg om. `NEXT_PUBLIC_CANONICAL_REDIRECT` används inte längre och kan tas bort.
4. **Supabase → Authentication → URL Configuration:**
   - *Site URL*: `https://ptapp2.vercel.app` (appens adress – e-postmallarna använder `{{ .SiteURL }}`).
   - *Redirect URLs*: `https://ptapp2.vercel.app/**`, `com.coavira.app://**`, `http://localhost:3000/**` och förhandsversionerna. Behåll `https://coavira.fit/**` – länkar som redan skickats dit vidarebefordras till appen.
   - Inloggningslänkar byggs från adressen användaren är på (`window.location.origin`), så PKCE-nyckeln och sessionen hör alltid till samma domän.
5. **Stripe:** `success_url` och `cancel_url` byggs från domänen användaren köper på (`request.nextUrl.origin` i `/api/checkout`), alltså appens domän. Webhooken fungerar på båda domänerna; rekommenderad adress är `https://ptapp2.vercel.app/api/stripe/webhook`.
6. **Google/Apple-inloggning:** Supabase-callbacken (`https://<projekt>.supabase.co/auth/v1/callback`) ändras inte.
7. **Wearables:** callback-adressen byggs från appens domän: `https://ptapp2.vercel.app/api/wearables/<leverantör>/callback`.
8. **Mobilappen:** laddar `https://ptapp2.vercel.app` som standard (`capacitor.config.ts`, `.github/workflows/mobile.yml`). Repo-variabeln `APP_URL` eller `CAPACITOR_SERVER_URL` skriver över den.

## Mobilapp (iOS och Android) med Capacitor

Native-apparna finns i `ios/` och `android/` (Capacitor 8) och byggs i GitHub Actions. Ingen Mac eller Android Studio behövs.

- **Så fungerar det:** appen använder SSR, API-routes, auth-callbacks och `proxy.ts` och kan därför inte exporteras statiskt. Native-appen laddar i stället den driftsatta webbtjänsten i en WebView (`server.url` i `capacitor.config.ts`). Webben byggs och driftsätts på Vercel exakt som förut; `.vercelignore` håller native-mapparna utanför Vercel.
- **App-id och namn:** `com.coavira.app`, "Coavira". Version 1.0 (Android `versionCode` 1).
- **Serveradress:** `CAPACITOR_SERVER_URL`. Standard är appens domän `https://ptapp2.vercel.app` (inte landningssidan). I GitHub kan den ändras med repo-variablerna `APP_URL`/`CAPACITOR_SERVER_URL` eller när arbetsflödet körs manuellt.
- **Byggen (`.github/workflows/mobile.yml`, "Mobilappar"):** körs vid ändringar i appfilerna på `main`, i pull requests och manuellt (Actions → Mobilappar → Run workflow). Under *Artifacts* på körningen finns:
  - `coavira-android-debug`: `app-debug.apk` som kan installeras direkt på en Android-telefon (tillåt installation från okänd källa).
  - `coavira-ios-simulator`: osignerad `App.app` för iOS-simulatorn. En riktig iPhone kräver signering via Apple-utvecklarkontot (TestFlight, senare steg).
- **Ikoner och startskärm:** källbilder i `mobile/assets` (ritas av `npm run mobile:icons` ur Coaviras märke). `npm run mobile:assets` skapar alla storlekar för båda plattformarna. Startskärmen är limegrön, i mörkt läge mörk.
- **Porträttläge:** låst på både iOS och Android (iPad: helskärm i porträtt).
- **Behörigheter:** kamera (streckkoder, profilbild, videosamtal), mikrofon (samtal) och bilder (iOS), med svenska förklaringar. Android säkerhetskopierar inte appdata (`allowBackup=false`), eftersom inloggning och hälsodata ligger i WebView.
- **Reservsidor:** `scripts/mobile-www.mjs` skapar `mobile/www/index.html` och `offline.html` (visas utan nätverk). De genereras och checkas inte in.
- **Lokalt (valfritt):** `CAPACITOR_SERVER_URL=http://<datorns-ip>:3000 npm run cap:ios` (macOS och Xcode) eller `npm run cap:android` (Android Studio). Bara mot http tillåts klartext och WebView-felsökning.
- **Igenkänning:** appen lägger till `CoaviraApp` i user agent (och `CoaviraPush` när bygget har push), så att webben kan känna igen native-appen.

### Mobilanpassning och native-funktioner (steg 3)

- **Apple/Google i appen:** Google tillåter inte inloggning i en WebView. I appen öppnas leverantören därför i systemets webbläsare (`@capacitor/browser`) och skickar tillbaka till `com.coavira.app://auth/callback?code=…`. `NativeBridge` stänger fönstret och växlar koden på `/auth/callback` i appens WebView, där PKCE-nyckeln finns. På webben är flödet oförändrat.
  - **Krävs i Supabase:** lägg till `com.coavira.app://**` under Authentication → URL Configuration → Redirect URLs.
- **E-post och lösenord** fungerar direkt i appen. E-postlänkar (bekräftelse, nytt lösenord) öppnas i telefonens webbläsare tills App Links/Universal Links är aktiverade (kräver signeringscertifikat och Apple Team ID).
- **Djuplänkar:** `com.coavira.app://klient/kalender` och appens egna https-länkar öppnar rätt sida, även vid kall start. Andra domäner och `//`-sökvägar ignoreras (ingen öppen omdirigering).
- **Push-notiser (grundstöd):** frågar först när användaren slår på "Push-notiser" i Inställningar (syns bara i appen). Enhetens token sparas i `push_tokens` och tas bort vid utloggning eller när push stängs av. Tryck på en notis öppnar `data.url` (bara interna sökvägar).
  - **Android:** lägg Firebase-filen `google-services.json` som repo-hemligheten `GOOGLE_SERVICES_JSON`; då byggs appen med push. Utan den visas "kommer i en kommande version".
  - **iOS:** kräver APNs-nyckel och Push-capability i Apple-kontot (certifikatfasen). `AppDelegate` vidarebefordrar redan enhetens token.
  - **Utskick** (Firebase Cloud Messaging från servern, t.ex. när en avisering skapas) görs i ett senare steg.
- **App Links / Universal Links (förberett):** `/.well-known/assetlinks.json` (miljövariabeln `ANDROID_APP_SHA256`) och `/.well-known/apple-app-site-association` (`APPLE_TEAM_ID`) svarar 404 tills värdena finns.
- **Utseende och rörelse:**
  - **Designsystemet** i `components/ui`: kort med `rounded-2xl` och mjuk skugga (`shadow-card`, mörkare i mörkt läge), knappar som trycks ner (`active:scale-95`), glaseffekt på sidhuvud, bottenmeny, menyer och notiser.
  - **Appbakgrund:** `.app-backdrop` med mjuka färgfält i stället för platt vitt eller svart.
  - **Sidbyten** tonar in via `app/klient/template.tsx` och `app/pt/template.tsx`. Aktiv flik markeras med en "pill" som växer in.
  - **Laddning:** skeleton loaders (`components/ui/skeleton.tsx`, `components/app-skeleton.tsx`) i stället för spinnrar när data hämtas.
  - **Bekräftelser** visas i appens egen dialog (`confirmDialog` i `components/ui/confirm.tsx`) i stället för `window.confirm`.
  - Allt följer *Minska rörelse*.
- **Stängknappar (v23):** dialoger och sidopaneler (`components/ui/dialog.tsx`, `sheet.tsx`) håller sig inom safe area; alla kryss är minst 44 × 44 px, runda och med bakgrund (`components/ui/close-button.tsx`). Små dölj-/ta bort-kryss i listor får 44 px träffyta med `touch-target` (globals.css).
- **Helskärm och safe area:** `viewport-fit=cover`; sidhuvuden, bottenmeny, samtalsvy och inloggningssidor lägger till `--safe-top`/`--safe-bottom` (från `env(safe-area-inset-*)` och Capacitors `--safe-area-inset-*` på Android). Android kör kant till kant (`EdgeToEdge`). På webben är marginalerna 0.
- **Betalning (v22):** Stripe Checkout öppnas i appen med `@capacitor/browser` (`src/lib/native/checkout.ts`): en Safari-vy med **Klar**, så att man alltid kan avbryta. Appens WebView lämnar aldrig appen.
  - Från appen (user agent `CoaviraApp`) sätter servern `success_url`/`cancel_url` till `/app-retur/<sida>` (`src/lib/app-return.ts`). Sidan skickar vidare till `com.coavira.app://<sida>`; `NativeBridge` (`appUrlOpen`) stänger vyn och öppnar kvittot/sidan i appen.
  - Stänger man vyn själv (`browserFinished`) slutar knappen snurra. Betalda köp registreras ändå av webhooken.
  - Stripe kräver https-adresser, därför går returen via `/app-retur` i stället för direkt till URL-schemat. Schemat `com.coavira.app` finns redan i appen, så inget nytt bygge krävs. `allowNavigation` för Stripe är borttaget ur `capacitor.config.ts` och försvinner vid nästa bygge.
  - Andra externa länkar (bilagor, Google Kalender) öppnas också i webbläsarvyn.
- **Kamera, mikrofon och filer:** streckkodsscanner, videosamtal och bilduppladdning använder WebView:ns kamera/filväljare med behörigheterna från steg 2.
- **Kända begränsningar:** anslutning av Strava/Garmin och `.ics`-nedladdning går via webbläsaren och fungerar bäst på webben tills de får egna appflöden.

## Arkitektur

```
src/
  proxy.ts                   Förnyar sessionen, skyddar /pt och /klient (Next 16:s "middleware")
  types/domain.ts            Domänmodeller
  lib/supabase/*             Klienter (webbläsare/server) och konfiguration
  lib/data/state.ts          Alla ändringar som serialiserbara actions + reducer
  lib/data/store.tsx         useAppData(): demo- eller Supabase-provider, SyncEngine
  lib/data/outbox.ts         Offlinekö (localStorage), backoff
  lib/data/supabase-source.ts  Laddning, rad ⇄ domän-mappning, skrivningar, realtid
  lib/data/seed.ts           Mockdata för demoläget
  lib/brand.ts, components/brand.tsx  Varumärket Coavira (namn, färger, logga)
  lib/calendar/*             Tider, lediga tider och krockkontroll
  components/calendar/*      PT- och klientkalender, dra-och-släpp (use-event-drag.ts)
  lib/notifications/*        Aviseringsregler (speglar databastriggern) och texter
  lib/offers/interests.ts    Lokal intressehistorik och matchning av PT-erbjudanden
  components/notifications/* Aviseringsmenyn
  lib/storage.ts             Uppladdning, signerade länkar (Storage) och demoläge
  lib/video.ts               Tolkning av YouTube-/Vimeo-/fil-länkar
  lib/calls/*                Samtal: signalering (Supabase/demo) och WebRTC-motor
  lib/wearables/*            Adaptrar (Fitbit, mock), sömnpoäng, serverlogik
  app/api/wearables/**       OAuth (connect/callback), synk och Fitbit-webhook
  app/api/food/**            Streckkodsuppslag och sök (Open Food Facts)
  lib/food-library.ts        Grundbibliotek med livsmedel
  lib/food-search.ts         Sökning, portioner och kontroll av streckkoder
  lib/exercise-library.json  Övningsbiblioteket (källa för app, demo och SQL)
  components/nutrition/*     Livsmedelsväljare, streckkodsscanner, makrofärger
  app/(logga-in|registrera|glomt-losenord|nytt-losenord|auth/callback)  Inloggning
  app/pt/**, app/klient/**   Vyerna
supabase/migrations/         Schema, RLS, triggers
supabase/seed.sql            Global övningsbank
supabase/tests/              RLS-tester (körs mot vanlig Postgres)
e2e/                         Webbläsartester (demo + Supabase-läge mot en mock)
```

**Ändringsflödet:** en vy anropar `actions.x()`. Det skapar en fullständig action med
klientgenererade id:n och tidpunkter. Actionen appliceras direkt i UI:t (optimistiskt),
läggs i offlinekön och skickas sedan till Supabase i ordning. Nekar databasen ändringen
(RLS eller validering) visas ett felmeddelande och kön fortsätter.

### Offline i träningsloggen

Gymmen har ofta dålig täckning, så loggen ska aldrig vänta på nätet:

- Varje avbockat set sparas först i en kö i `localStorage` och skickas därifrån.
  Skrivningarna är idempotenta (upsert på `(workout_id, workout_exercise_id, set_index)`,
  id:n skapas i klienten), så ett omskick ger aldrig dubbletter.
- Vid nätverksfel väntar kön med exponentiell backoff (2–60 s). Den försöker också igen
  direkt när webbläsaren säger att nätet är tillbaka (`online`) och när fliken blir
  aktiv. Ordningen behålls, så "passet startat" alltid kommer före första setet.
- En indikator visar "Offline – N ändringar sparade lokalt". När allt är synkat syns den inte.
- Laddas appen om utan nät startar den från en lokal cache, och köade ändringar
  spelas upp ovanpå. Cache och kö rensas vid utloggning. Finns osynkade ändringar
  frågar appen först.
- **Begränsning:** det finns ingen service worker än, så sidan i sig kan inte öppnas
  från noll utan nät. Det typiska fallet, att nätet försvinner mitt i passet, fungerar.
  Nästa steg är en PWA med en service worker som cachar app-skalet.

## Säkerhet och GDPR (hälsodata = art. 9)

- **RLS på alla tabeller**, och alla policyer gäller bara inloggade. Hälsodata
  (pass, set, vikt, kost, måltider, meddelanden) kan bara läsas av klienten själv
  och klientens **aktiva** PT. En PT med obesvarad förfrågan ser bara namnet.
- **Triggers** stoppar det som RLS inte räcker till för:
  - Klienten kan inte ändra programmet i sina pass.
  - Ingen kan byta parterna i en relation eller bokning, så en PT kan inte peka om en relation till en annan klient.
  - Rollen på en profil kan inte ändras.
  - En klient kan bara skapa *pending*-förfrågningar på tider som `available_slots()` erbjuder, och kan bara avboka. PT, klient och typ går inte att ändra i efterhand.
  - Samma tid kan inte dubbelbokas (exclusion constraint på tidsintervallet).
- **Samtycke**: krävs för klientkonton och sparas i `profiles.health_data_consent_at`.
  En check constraint gör att det inte går att skapa ett klientkonto utan samtycke.
- **Ingen beteendeprofil på servern:** intressen för personliga erbjudanden räknas fram och sparas bara på klientens enhet. De kan stängas av, och de raderas vid utloggning. Aviseringar innehåller tider och namn, men aldrig hälsodata.
- **Dataportabilitet** (art. 20): klienten kan exportera all sin data som JSON.
- **Samtycket gäller även API:t** (v23): hälsodata kan bara sparas för en klient med samtycke, oavsett om anropet kommer från appen eller direkt mot Supabase.
- **Radering** (art. 17): *Radera mitt konto* (`POST /api/account/delete`) tar bort filerna i Storage, PT:ns Stripe Connect-konto och kunden hos RevenueCat, och raderar sedan användaren med `auth.admin.deleteUser`. Allt i databasen raderas via kaskad.
- **Filer**: chattbilagor och övningsvideor ligger i privata buckets med RLS och visas via signerade länkar. Profilbilder ligger i en publik bucket, men utan listning.
- **API:t**: zod-validering, rate limiting och Origin-kontroll (se v23). Hemliga nycklar finns bara i serverkod (`server-only`); `scripts/check-secrets.mjs` kontrollerar byggd webbläsarkod.
- **Mobilappen** laddar webbappen från dess egen domän. Sessionen är en cookie i appens egen WKWebView/WebView-lagring (iOS Data Protection/Android-sandlåda), och lokal data rensas vid utloggning.
- `proxy.ts` styr bara navigeringen. Åtkomstkontrollen ligger i databasen, så en
  manipulerad roll i användarens metadata ger ingen data.

**Kvar inför lansering:**
1. Juridiskt granskad integritetspolicy (`/integritet` är ett utkast) och personuppgiftsbiträdesavtal (DPA) med Supabase.
2. PWA/service worker för att öppna appen helt offline.
3. Betalning för bokningar (t.ex. Stripe eller Swish Handel).
4. Fler inloggningssätt (BankID, Google) och tvåstegsverifiering för PT-konton.
5. Lagringstid för gamla loggar och meddelanden.
6. Genererade databastyper (`supabase gen types typescript`) i stället för de handskrivna radtyperna.

## Tester

Allt körs av CI vid varje push (`.github/workflows/ci.yml`) – utan hemligheter, mot mockar. Samma sak lokalt:

```bash
npm run typecheck && npm run lint   # typecheck kör `next typegen` först (sidornas typer)
npm run test:unit                   # alla e2e/*.unit.ts och *.unit.mjs
PGHOST=localhost PGUSER=postgres PGPASSWORD=… npm run test:db   # schema + RLS mot Postgres 15+

npm run build
npm run test:e2e -- demo            # ~60 webbläsartester i demoläget
npm run test:e2e -- crm             # CRM-testerna mot e2e/mock-crm.mjs (ny server per test)
npm run test:e2e -- supabase --build  # Supabase-läget mot e2e/mock-supabase.mjs (eget bygge)
npm run test:e2e -- demo v94 v96    # bara vissa tester · --list visar sviterna
node scripts/permissions.mjs        # tillåt-texterna i iOS/Android stämmer med mobile/permissions.json
```

Löparen (`scripts/e2e.mjs`) startar servern, mockarna och testerna ett i taget. Tester som inte ingår i
en svit (RevenueCat, kamera, CRM-webbplatsen m.fl.) startas som det står överst i testfilen:

```bash
# Enskilda webbläsartester, se kommentarerna överst i respektive fil:
node e2e/demo-mode.test.mjs
node e2e/supabase-mode.test.mjs
node e2e/v2-features.test.mjs   # kräver Chromium-flaggorna i filen (falsk kamera/mikrofon)
node e2e/v3-features.test.mjs   # mot e2e/mock-openfoodfacts.mjs; kamerafallet läser en riktig EAN-13
                                # ur en genererad video (node e2e/make-barcode-video.mjs)
node e2e/calendar.test.mjs      # boka → väntar → PT accepterar → bekräftat, blockering, krockar, vyer
node e2e/v5-coavira.test.mjs    # branding, systemtema, aviseringar, erbjudanden, dra-och-släpp och ombokning
node e2e/v9-livsmedel.test.mjs  # Barebells/Nocco/Coca-Cola mot OFF-mocken, ml, UPC/EAN, egen produkt
node e2e/v10-ux.test.mjs        # förnamn, veckoslider (svep), .ics-export, animationer i bild, minska rörelse
node e2e/v11-tjanster.test.mjs  # mersälj, kostlås, passgräns, kostbyggaren (st, gram-buggen, recept), "01", mobil
node e2e/v13-pass-profil-kost.test.mjs # förhandsvisning, egna pass, klarmarkering, program i kalendern, profilbild, kamera, kost, dl/msk
node e2e/landing.test.mjs       # landningssidan: struktur, fakta, länkar, demos, 360–1440 px, minska rörelse, SEO, appen → /kom-igang
node e2e/landing-shots.mjs <mapp> # skärmdumpar av landningssidan i fyra bredder
node e2e/landing-perf.mjs         # prestanda på mobil: sidhöjd, huvudtråd i vila, bildrutor vid scroll
npx tsx --tsconfig tsconfig.json e2e/site-url.unit.ts  # domänuppdelningen (enhetstest)
node e2e/host-split.test.mjs     # domänuppdelningen mot servern (Host-huvuden; i Supabase-läge även inloggning)
node e2e/seo.test.mjs            # metadata, Open Graph, JSON-LD, robots/sitemap och GA4 med samtycke
node e2e/v15-app-demo.test.mjs  # mobilappen (låtsas-Capacitor): djuplänkar, kall start, push, safe area, webben opåverkad
node e2e/v15-app-oauth.test.mjs # mobilappen i Supabase-läge: Google i systemwebbläsaren, PKCE, tillbaka via com.coavira.app://
node e2e/v14-regler.test.mjs    # Kostschema-filter/tagg, logiska enheter, tidsspärr, vikter krävs, uppvärmning/nedvarvning, samtalslås
node e2e/v12-multi-pt.test.mjs  # logomeny, flera PT:er, chatt per PT, missat samtal, kostval, kost-PT, intressen → Framsteg
node e2e/v16-varukorg-boost.test.mjs # varukorg (flera PT:er, mersälj, kassa per PT, sparas), PT Boost, Utvald i Hitta PT och klockan
node e2e/v16-supabase.test.mjs  # Supabase-läge: cart_items (+ antal), kassa med antal och serviceavgift, Boost via Stripe, webhook
node e2e/v18-plus-referral.test.mjs # Plus-lås, uppgraderingsrutan, inbjudningsvyn (klient/PT), inlösen, /ref/KOD
node e2e/v18-supabase.test.mjs  # Supabase-läge: my_account, referrals, inlösen i välkomststeget, Plus via Stripe, webhook
node e2e/v19-ovningar-ptkod.test.mjs # egna övningar (klient + PT), Bjud in existerande klient, kod i Inställningar, avgift 5/10 %
node e2e/v19-supabase.test.mjs  # Supabase-läge: custom_exercises, create_pt_invite, redeem_pt_invite (Inställningar + välkomststeget), Stripe 5/10 %
node e2e/v20-lansering.test.mjs # Radera mitt konto (klient/PT), obligatorisk bockruta, /privacy /terms, 404, inga digitala köp i iOS-appen
node e2e/v20-supabase.test.mjs  # Supabase-läge: kontoradering via Auth admin-API + Storage, felvy när data inte kan laddas
node e2e/mock-revenuecat.mjs &  # (krävs av v21) RevenueCats REST-API på :54600
node e2e/v21-supabase.test.mjs  # Köp i appen: RevenueCat-webhook (Plus, Boost, återbetalning), synk, köpvyn i iPhone-appen
node e2e/v22-app-checkout.test.mjs # (demo) Vilotimer −15/+15 s, /app-retur, djuplänk från Stripe stänger webbläsarvyn
node e2e/v22-supabase.test.mjs  # Stripe i appen: retur via /app-retur, Browser.open med Klar, knappen släpper när vyn stängs
node e2e/v23-safe-area.test.mjs # (demo) Stängknappar ≥ 44 px under statusfältet i dialoger/paneler, sitemap.xml-headers
node e2e/connect-onboarding-demo.test.mjs # (demo) PT-onboardingen med simulerad Stripe-koppling
npx tsx --tsconfig tsconfig.json e2e/goals.unit.ts # BMR/TDEE, reglaget, energigolv, makron och prognos
npx tsx --tsconfig tsconfig.json e2e/progression.unit.ts # progressiv överbelastning och pyramid
npx tsx --tsconfig tsconfig.json e2e/splits.unit.ts      # splits och schemaläggning
npx tsx --tsconfig tsconfig.json e2e/activity.unit.ts    # kalorimätaren: dubbletter, dagssumma, MET
npx tsx --tsconfig tsconfig.json e2e/adaptive.unit.ts    # dynamiska viktkurvan: förbränning, förtroende, frekvens, förankring
npx tsx --tsconfig tsconfig.json e2e/v35.unit.ts # hälsningen (05/10/18)
npx tsx --tsconfig tsconfig.json e2e/progress-summary.unit.ts # Framstegskorten: Viktnedgång/Tappat fett och Ökad muskelmassa
node e2e/v40-framsteg.test.mjs # (demo, 390 px) bara två kort + stor graf, logga vikt i grafen, Historik från passet
npx tsx --tsconfig tsconfig.json e2e/chat-inbox.unit.ts # inkorgen: olästa, sortering, förhandsvisning, adresser
npx tsx --tsconfig tsconfig.json e2e/quick-log.unit.ts  # snabbloggningen: måltid efter klockan, snabbval, gruppering
npx tsx --tsconfig tsconfig.json e2e/active-split.unit.ts # aktivt schema: Nästa pass, rotation, veckans pass
node e2e/v43-passbyggare.test.mjs # (demo, 390 px) tomma fält, egen övning i passbyggaren, nya övningar, dagar/vecka, Nästa pass
node e2e/v46-mikro.test.mjs      # (demo, 390 px, mörkt läge) mikroanimationer, kvitton, tomma lägen, minska rörelse
node e2e/v47-crm.test.mjs        # (demo + e2e/mock-crm.mjs) internt CRM: berikning, spärrar, dubbletter, kö, webhook, avregistrering
node e2e/v48-crm-deploy.test.mjs # (COAVIRA_DEPLOYMENT=crm) CRM som egen webbplats: bara CRM:et finns, ingen indexering
node e2e/v49-instagram.test.mjs  # (demo + Apify-attrapp) Instagram-profiler och hashtaggar via Apify
node e2e/v50-prospektering.test.mjs # (demo + Apify-attrapp) automatisk prospektering med kvalitetskrav
node e2e/v42-chatt-kost.test.mjs # (demo, 390 px, touch) inkorg → konversation → svar, Kost-sidan, låst sidledssvep
node e2e/v35-demo.test.mjs     # (demo) God morgon/Hej/God kväll med falsk klocka, byte utan omladdning, Framsteg med bara mål
node e2e/mock-resend.mjs &     # (krävs av v35-supabase) Resends API på :54800 (RESEND_API_KEY=re_test RESEND_API_BASE=http://localhost:54800)
npx tsx --tsconfig tsconfig.json e2e/exercise-groups.unit.ts # muskelgrupperna (Biceps/Triceps, Baksida lår/Säte/Vader …)
node e2e/v38-ovningar.test.mjs # (demo) byt övning i split, muskelgrupper/filter/sök, drag-and-drop i split och eget pass, Lägg till övning i passet
node e2e/v52-navigering.test.mjs # (demo, 390 px) upplägg och vilodagar, Strava borta, PT:ns bottenmeny, belöningar, historik, KPI-kort
node e2e/v51-plattform.test.mjs # (demo, 390 px) klickbara dagar och planering, PT-länkar, diagram, sammanfattning efter passet
node e2e/v37-mobil.test.mjs   # (demo, 360 px) ingen overflow, viktfältet, Varför?, Ta bort passet längst ned, profilen som inställningsnav
node e2e/v36-supabase.test.mjs # Pop-upen: syns bara för den som aldrig valt, Fråga mig senare → nästa inloggning, Ja → Resend-segmentet, Nej → ingen kontakt
node e2e/v35-supabase.test.mjs # Nyhetsbrev → Resend: klient → "Klient - Nyhetsbrev", PT → "PT - Nyhetsbrev", kryss bort → avregistrerad, inget samtycke → ingen kontakt
node e2e/v34-demo.test.mjs     # (demo) Avtalet i intro-flödet, nyhetsbrev, dynamisk kurva, drag-and-drop i pass och split, raka set, /avtal
node e2e/v32-traning-demo.test.mjs # (demo) Progression i passet, vilotid, lägg till set/övning, splits (klient + PT), kalorimätaren, rensad profil
node e2e/v31-intro-demo.test.mjs # (demo, MODERATION_TEST_BLOCK_COLOR=ff00ff) Välkomststeget utan namn, steg 1 med bildfiltret, klientens mål, Framsteg mot plan
node e2e/v31-supabase.test.mjs  # Befintliga konton tvingas genom intro-flödet; klient: steg 1 → mål → klar; PT: steg 1 → villkor → aktiverat
node e2e/v30-mal-intro.test.mjs  # (demo) Intro-flödet, reglaget räknar om i realtid, två grafer, Profil → Mål, PT:ns vy, friskrivning
node e2e/v30-supabase.test.mjs   # Intro-flödet sparar i client_goals (eget id, födelseår, kalorimål) och loggar vikten
node e2e/v29-filter-mealprep-mallar.test.mjs # (demo, MODERATION_TEST_BLOCK_COLOR=ff00ff) Bildfiltret, kostsökningen stängs utanför, Mealprep, spara/läsa in mallar
node e2e/v29-supabase.test.mjs  # (MODERATION_TEST_BLOCK_COLOR=ff00ff) Uppladdning via servern (WebP, egen mapp), moderation_events, chattbehörighet, klientmall med client_id
node e2e/connect-onboarding.test.mjs # Supabase-läge: onboardingspärren, profil + Stripe Connect, callback, delad betalning, account.updated
node scripts/build-email-templates.mjs --check # e-postmallarna i supabase/templates/ är genererade från scripts/build-email-templates.mjs
node e2e/email-templates.test.mjs # Mallarna renderas med Go html/template (som Supabase), länkar, storlek, mobil/mörkt läge; med BASE_URL även klick-genom
node scripts/check-secrets.mjs  # inga hemliga nycklar i .next/static (bygg först med hemligheterna satta)
# Supabase-läget kör även mot e2e/mock-stripe.mjs (STRIPE_API_BASE=http://localhost:54500)
```

RLS-testerna (`rls`, `rls_v2` … `rls_v15`) och ett migreringstest för v4 kontrollerar bland annat följande:
- Andra klienter och andra PT:er ser ingen hälsodata.
- En PT med obesvarad förfrågan ser ingen hälsodata.
- Klienten kan inte ändra sitt program.
- Klienter kan bara boka lediga tider, inte dubbelboka och inte se andras bokningar.
- Ombokning: bara preliminära pass flyttas i flödet. Klienten kan acceptera PT:ns tid eller föreslå en ledig tid, men aldrig ändra passets innehåll eller flytta ett bekräftat pass. `awaiting` och tidigare tid sätts av databasen.
- Aviseringar skapas bara av triggern. Ingen kan skapa eller ändra en avisering åt någon annan, och mottagaren kan bara sätta `read_at` eller ta bort sina egna.
- Registrering och välkomststeget: telefonnummer normaliseras, kontotypen kan bara väljas en gång och bara via `complete_onboarding`, och klientkonton kräver samtycke.
- PT-konton: självregistrering med PT-roll i metadatan ger ett konto utan kontotyp. Välkomststeget, direkta uppdateringar och egna PT-profiler stoppas. Bara admin (`app_metadata` eller `admin_make_trainer`) kan skapa PT:er.
- PT bara via e-post: Apple och Google kan inte kopplas till PT-konton, inte heller för PT:er skapade via dashboard, och ett Google-konto kan inte göras till PT. Klienter kan fortfarande använda Apple och Google.
- Inga gratispass: 0 kr, 100 % rabatt eller "gratis" i texten stoppas, och en PT utan pris kan inte publiceras.
- PT-erbjudanden: bara i PT:ns egna inriktningar. Klienter ser bara aktiva och giltiga erbjudanden från publicerade PT:er.
- Accept, nekande och avbokning ger rätt lediga tider; gamla bokningar migreras korrekt till kalendern.
- Radering av konto tar bort allt via kaskad.
- Bilagor, övningsvideor och samtalskanaler kan bara nås av rätt parter.
- Wearable-tokens är oläsbara för inloggade användare.
- Egna produkter är privata, och den delade produktcachen kan bara skrivas av servern.
- Övningsnamn kan bara sättas av klientens aktiva PT.
- v11: PT kan inte ändra certifikat. Köp kan inte skapas eller markeras betalda av klienten. Priset hämtas från tjänsten, och fel belopp avvisas.
- v11: en betalning aktiverar relationen. Pass 6 av 5 stoppas både som träningspass och i kalendern, och en avbokning ger tillbaka passet.
- v13: klienten skapar, ändrar och tar bort sina egna pass, men kan inte skapa pass i PT:ns namn eller klarmarkera. Egna pass tar inga betalda pass, och PT:n ser dem men kan inte ändra dem. Program kopplat till ett bokat pass tar inget extra pass. Bara passets PT klarmarkerar, och profilbilden måste vara en https-adress eller en bild.
- v15: push-tokens kan bara skrivas via `register_push_token`, är privata, flyttas till den som loggar in på telefonen och tas bort vid utloggning. Utloggade kan inte registrera tokens.
- v14: profilbilden kan laddas upp och ersättas (upsert) i den egna mappen men inte i någon annans. Kost-PT-flaggan följer aktiva kosttjänster. Varken PT eller klient kan markera ett pass som genomfört innan det ägt rum, klarmarkering kräver vikter i viktövningar, och samtal kräver köp eller bokat pass.
- v12: tre PT:er samtidigt, PT:er ser inte varandras chattar eller samtal och ändrar inte varandras pass eller scheman, bara ett aktivt kostschema, och klienten väljer det. Lämna PT stänger åtkomsten och PT:n kan inte återaktivera relationen. Kost-PT säljer inga pass, och intressen och mätpunkter är privata.
- v11: kostplan kräver köpt kost (och låses vid återbetalning). Klienten kan inte köpa hos en annan PT än sin aktiva, och recept är privata.

Supabase-e2e:n kör en mock av Supabase och kontrollerar:
- Inloggning och felmeddelanden.
- Rollstyrd navigering.
- Offlinekön: nätet stängs av mitt i ett pass och set skickas i rätt ordning när nätet är tillbaka.
- Att ändringar som databasen nekar inte blockerar kön.
- Att utloggning rensar lokal data.
- Kalendern: pass från databasen visas hos klient och PT, lediga tider hämtas via RPC och bokningsförfrågan sparas.
- PT:ns första inloggning ("Välj lösenord" skickar en länk via Supabase Auth), och att en PT-session från Google loggas ut och inte kommer åt PT-panelen.
- PT-inloggningen har bara e-post och lösenord. Klientkonton släpps inte in där, och en PT-roll i `user_metadata` ger ingen tillgång till PT-panelen.
- Startsidan har Apple, Google, registrering och inloggning. OAuth startas med rätt leverantör och retur-URL (PKCE). Registreringen skickar e-post, normaliserat telefonnummer och lösenord, och välkomststeget sparar kontotypen.
- Aviseringar och erbjudanden laddas från databasen, lästa aviseringar sparas, och klientens accept av en ny tid skickas.

## Teknik

Next.js 16 (App Router, `cacheComponents`, `proxy.ts`), React 19, TypeScript, Supabase
(`@supabase/ssr`, Postgres, Auth, Realtime), Tailwind v4, shadcn/ui, Radix, lucide-react,
Recharts 3, dnd-kit, react-day-picker, sonner och next-themes.

shadcn-komponenterna är kopierade från [shadcn-ui/ui](https://github.com/shadcn-ui/ui)
(`apps/v4/registry/new-york-v4/ui`), eftersom `ui.shadcn.com` var blockerad i byggmiljön.
`components.json` är konfigurerad, så `npx shadcn add <komponent>` fungerar i en miljö med
nätåtkomst.
