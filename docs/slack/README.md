# Slackbottarna (v83, v85, v86)

Två bottar, var sin Slack-app med en inkommande webhook. Inga bot-tokens, ingen AI
och inga e-postadresser eller telefonnummer skickas till Slack.

**v85: inget spam.** Bottarna postar inte längre löpande notiser – bara schemalagda
sammanfattningar (all tid i `Europe/Stockholm`):

| Bot | Kanal (förslag) | Postar | Körs av |
|---|---|---|---|
| **Coavira Möten** | `#möten` | **Morgonrapport** vardagar 07:00 (dagens möten). **Söndagsrapport** 18:00 (veckan som gått + kommande vecka). **Veckoanalys** fredagar 20:00 (genomförda möten per person + hur leads rört sig i pipelinen). Plus PT:er som skapar konto / blir aktiverade. | `GET /api/crm/slack/tick` var 10:e minut |
| **Dev Helper** | `#dev` | **Patch Notes** – nya versioner, fixar, ändringar och nattens säkerhetskontroller samlade i *ett* meddelande, fredagar 16:00 eller när någon skriver `/patchnotes`. | Händelserna köas av GitHub Actions; utskicket av tick-rutten eller `/patchnotes` |

**v86: samma möte en gång.** Ett möte som både ligger i Google Kalender och är bokat med
"Boka samtal" i CRM:et räknas en gång i alla rapporter – som CRM-samtalet (leadens namn,
den som bokade, uteblev). Kalendern bidrar bara med videolänk, plats och fler ägare. Samma
möte = kalenderhändelsen börjar inom 15 minuter från CRM-tiden och ligger i samma persons
kalender som bokade samtalet, eller nämner leadens för- eller efternamn i titeln.

**v86: 📅 notis när ett kundmöte läggs in i kalendern.** Tick-rutten tittar efter händelser
som lagts in i kalendrarna de senaste 3 timmarna och postar *en* notis per möte i `#möten`:
titel, tid, vem som bokade, videolänk och knappar till CRM:et/kalendern. Bara kundmöten –
en gäst utanför de egna kalendrarnas domäner, eller ett möte som hör till en lead i CRM:et.
Interna möten ger ingen notis. Står mötet redan i CRM:et visas leadens namn ("Registrerat i
CRM:et ✅"), annars en påminnelse om att trycka **Boka samtal**. Gästernas e-postadresser
används bara för att avgöra vad som är externt och skickas aldrig till Slack.
`SLACK_CALENDAR_PINGS=off` stänger av notiserna.
Testa: *Actions → Mötesboten → Run workflow → "Testa kalendernotisen"* skickar notisen för det
senast inlagda kundmötet (de senaste 14 dagarna), märkt 🧪 Testutskick. Svaret i körningens
logg (`booking`) visar bara antal: kommande händelser, nyligen inlagda, med extern gäst och
kopplade till CRM:et – inga namn, eftersom loggarna kan vara publika.

Morgon- och söndagsrapporten har knapparna **Simons möten** och **Max möten**. Ett klick
visar personens möten (dagens resp. kommande veckans) som ett *ephemeral*-meddelande –
bara den som klickade ser listan, inget postas i kanalen.

## 1. Skapa Slack-apparna

1. Gå till <https://api.slack.com/apps> → **Create New App** → **From a manifest**.
2. Välj workspacet och klistra in [`dev-helper.yml`](dev-helper.yml). Skapa.
   (Finns appen redan: appen → **App Manifest** → klistra in → **Save Changes**.)
3. Klicka på appen → vänstermenyn **Features → Incoming Webhooks** → slå på
   **Activate Incoming Webhooks** (uppe till höger) → längst ner **Add New Webhook** → välj `#dev`
   → **Allow**. Kopiera adressen under "Webhook URL" (`https://hooks.slack.com/services/…`). Den är hemlig.
   Står det "Request to Install" måste en Slack-admin godkänna appen först.
4. Gör samma sak med [`coavira-moten.yml`](coavira-moten.yml) och kanalen `#möten`.
5. Lägg gärna till en ikon under **Basic Information → Display Information**.

### Knappar och `/patchnotes` (v85)

Manifesten slår på det här, men kontrollera i varje app:

- **Interactivity & Shortcuts** → *Interactivity* **On**, Request URL
  `https://<CRM-adressen>/api/crm/slack/interactive` (samma adress för båda apparna).
- Endast Dev Helper: **Slash Commands** → `/patchnotes`, Request URL
  `https://<CRM-adressen>/api/crm/slack/commands`. Kräver omfånget `commands` –
  Slack ber dig installera om appen (**Install App → Reinstall to Workspace**).
- **Basic Information → App Credentials → Signing Secret** → kopiera till Vercel
  (`SLACK_MEETINGS_SIGNING_SECRET` resp. `SLACK_DEV_SIGNING_SECRET`, se 3). Utan dem svarar
  rutterna 404 och knapparna gör ingenting.

`/patchnotes` – skicka nu och töm kön · `/patchnotes preview` – förhandsvisa (bara du ser den,
med knappen *Skicka till kanalen*) · `/patchnotes status` – hur många händelser som väntar.

## 2. Databasen

Kör migrationerna i ordning i Supabase (SQL Editor eller `supabase db push`):
`20261206000000_v83_slack_bots.sql`, `20261207000000_v84_analytics_cleanup.sql`,
`20261208000000_v85_slack_reports.sql`.

v85 sparar vem som bokade varje CRM-samtal (`crm_leads.meeting_booked_by`), loggar varje
statusbyte i `crm_status_changes` (för veckoanalysen) och slutar lägga enskilda bokningar i kön.

## 3. Servern (Vercel – projektet där CRM:et körs)

| Variabel | Värde |
|---|---|
| `SLACK_MEETINGS_WEBHOOK_URL` | Webhooken för Coavira Möten |
| `SLACK_DEV_WEBHOOK_URL` | Webhooken för Dev Helper – **krävs på servern från v85** (Patch Notes skickas härifrån) |
| `SLACK_MEETINGS_SIGNING_SECRET` | Coavira Mötens *Signing Secret* (knapparna) |
| `SLACK_DEV_SIGNING_SECRET` | Dev Helpers *Signing Secret* (`/patchnotes`) |
| `CRON_SECRET` | Lång slumpad sträng (minst 16 tecken), t.ex. `openssl rand -hex 32` |
| `SECURITY_REPORT_SECRET` | En annan lång slumpad sträng |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Tjänstkontots JSON-nyckel (se 5) |
| `GOOGLE_CALENDAR_IDS` | Kalendrarna, kommaseparerade, t.ex. `max@coavira.fit,simon@coavira.fit` |
| `GOOGLE_DELEGATION` | `1` med domänomfattande delegering (se 5b) |

Valfria (v85):

| Variabel | Standard | |
|---|---|---|
| `SLACK_MEETING_PEOPLE` | personkalendrarna i `GOOGLE_CALENDAR_IDS` | Knapparna, t.ex. `Simon=simon@coavira.fit,Max=max@coavira.fit` |
| `MORNING_REPORT_HOUR` | `7` | Morgonrapporten (vardagar) |
| `SUNDAY_REPORT_HOUR` | `18` | Söndagsrapporten |
| `FRIDAY_REPORT_HOUR` | `20` | Veckoanalysen (fredagar) |
| `PATCHNOTES_WEEKDAY` | `5` | Veckodag för Patch Notes (0 = sön … 6 = lör), `off` = bara `/patchnotes` |
| `PATCHNOTES_HOUR` | `16` | Klockslag för Patch Notes |
| `SLACK_PATCHNOTES_USERS` | alla | Slack-användar-id:n (`U…`) som får skicka med `/patchnotes` |
| `SLACK_CALENDAR_PINGS` | på | `off` = ingen notis när ett kundmöte läggs in i kalendern (v86) |

Ingen av dem får börja med `NEXT_PUBLIC_`. `SUPABASE_SERVICE_ROLE_KEY` behövs (finns redan).

## 4. GitHub (Settings → Secrets and variables → Actions)

**Secrets**

| Namn | Värde |
|---|---|
| `CRON_SECRET` | Samma som på servern |
| `SECURITY_REPORT_SECRET` | Samma som på servern |

`SLACK_DEV_WEBHOOK_URL` behövs inte längre i GitHub (v85) och kan tas bort där.

**Variables**

| Namn | Värde |
|---|---|
| `SLACK_TICK_URL` | `https://<CRM-adressen>/api/crm/slack/tick` |
| `SECURITY_REPORT_URL` | `https://<CRM-adressen>/api/crm/security-report` (patchnoteringarna skickas till `/api/crm/devlog` på samma adress) |
| `SECURITY_CHECK_URLS` | Valfri, standard `https://coavira.fit,https://ptapp2.vercel.app` |

Arbetsflödena gör ingenting förrän respektive hemlighet finns. Prova med
**Actions → Mötesboten → Run workflow** och välj en rapport under *Skicka en rapport nu*
(`morning`, `sunday`, `friday` eller `patchnotes`).

GitHubs schemalagda körningar kan bli några minuter sena. En rapport skickas ändå om
körningen kommer inom tre timmar efter utsatt tid, och aldrig två gånger samma dag.

## 5. Google Kalender

**a) Tjänstkontot**
1. [Google Cloud Console](https://console.cloud.google.com/) → nytt projekt (eller befintligt) →
   aktivera **Google Calendar API**.
2. **IAM & Admin → Service Accounts → Create**. Ingen roll behövs.
   **Keys → Add key → JSON**. Hela filens innehåll blir `GOOGLE_SERVICE_ACCOUNT_JSON` (Sensitive i Vercel).
   Radera filen efteråt.
   - Står det "Service account key creation is disabled": stäng av policyn
     `iam.managed.disableServiceAccountKeyCreation` (och `iam.disableServiceAccountKeyCreation`) för
     projektet under **IAM & Admin → Organization Policies → Manage policy → Override parent's policy →
     Enforcement Off**, skapa nyckeln och sätt sedan tillbaka **Inherit parent's policy**. Rollen
     *Organization Policy Administrator* på organisationen krävs.

**b) Läsrätt – domänomfattande delegering (rekommenderas: ingen behöver dela något)**
1. Kopiera tjänstkontots **Unique ID** (sifferkoden på tjänstkontots sida, samma som `client_id` i JSON-filen).
2. [admin.google.com](https://admin.google.com) (superadmin) → **Säkerhet → Åtkomst och datakontroll →
   API-kontroller → Hantera domänomfattande delegering → Lägg till ny**.
3. **Klient-ID:** sifferkoden. **OAuth-omfång:** `https://www.googleapis.com/auth/calendar.readonly`.
   **Auktorisera**.
4. I Vercel: `GOOGLE_DELEGATION=1` och `GOOGLE_CALENDAR_IDS` = personernas e-postadresser,
   t.ex. `max@coavira.fit,simon@coavira.fit`. Redeploy.

Boten läser då varje persons kalender som den personen, med bara läsrätt, och bara kalendrarna i
`GOOGLE_CALENDAR_IDS`. En gemensam kalender (`…@group.calendar.google.com`) läses som
`GOOGLE_DELEGATE_USER` (valfri, annars första personen i listan) – den personen måste ha tillgång till den.
Ny i teamet: lägg till adressen i `GOOGLE_CALENDAR_IDS` och gör Redeploy.

**b2) Alternativ – delning per person (utan delegering)**
Varje person: Google Kalender → kalenderns inställningar → **Dela med specifika personer** →
tjänstkontots e-post (`…@….iam.gserviceaccount.com`) med **Se alla händelseuppgifter**. Går det
inte att välja måste en admin tillåta extern delning av all information
(admin.google.com → Appar → Google Workspace → Kalender → Delningsinställningar).

**Kontroll:** kör **Actions → Mötesboten → Run workflow** och läs svaret i loggen. `"errors":[]` =
alla kalendrar lästes. `unauthorized_client` = delegeringen är inte godkänd (fel klient-id eller
omfång); `404` = kalendern finns inte eller är inte delad.

Inställda möten och möten man tackat nej till hoppas över. Ett möte som finns i flera kalendrar räknas en gång.

## Säkerhetskontrollen

`scripts/devhelper/run-checks.mjs` kör:

- `npm audit` (produktionsberoenden, high/critical)
- hemligheter i repot (`scan-secrets.mjs`)
- RLS-/databastesterna mot en tom Postgres i GitHub Actions
- typkontroll
- passiva kontroller av den publika sajten: säkerhetsheaders, TLS-certifikatets giltighet, att
  `/admin` och admin-API:t inte är öppna, samt SPF, DMARC och DKIM

Inga attacker eller skanningar mot produktionen, bara vanliga GET-anrop och DNS-uppslag.

Vid fel: ett GitHub-ärende märkt `security-check` och en röd varning överst i
adminpanelen. När kontrollerna går igenom igen stängs ärendet och varningen försvinner.
Varje körning hamnar i Dev Helpers kö och sammanfattas i nästa Patch Notes (v85) –
inget eget Slack-meddelande per körning.

Lokalt: `node scripts/devhelper/run-checks.mjs out.json --offline` och
`node scripts/devhelper/report.mjs out.json --dry-run`.
