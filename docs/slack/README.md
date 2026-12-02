# Slackbottarna (v83)

Två bottar, var sin Slack-app med en inkommande webhook. Inga tokens, ingen AI
och inga e-postadresser eller telefonnummer skickas till Slack.

| Bot | Kanal (förslag) | Postar | Körs av |
|---|---|---|---|
| **Dev Helper** | `#dev` | Patchnoteringar när main uppdateras (README-avsnittet "Nytt i vNN", annars commit-rubrikerna). Säkerhetskontrollen varje natt: vid fel, när det blir grönt igen och en sammanfattning på måndagar. | GitHub Actions |
| **Coavira Möten** | `#möten` | Nya CRM-samtal och Google Kalender-möten, "Dagens möten" vardagar 07:30, påminnelse 15 min innan, PT:er som skapar konto (🎉 om de finns i CRM:et) och PT:er som blir aktiverade. | `GET /api/crm/slack/tick` var 10:e minut |

## 1. Skapa Slack-apparna

1. Gå till <https://api.slack.com/apps> → **Create New App** → **From a manifest**.
2. Välj workspacet och klistra in [`dev-helper.yml`](dev-helper.yml). Skapa.
3. Klicka på appen → vänstermenyn **Features → Incoming Webhooks** → slå på
   **Activate Incoming Webhooks** (uppe till höger) → längst ner **Add New Webhook** → välj `#dev`
   → **Allow**. Kopiera adressen under "Webhook URL" (`https://hooks.slack.com/services/…`). Den är hemlig.
   Står det "Request to Install" måste en Slack-admin godkänna appen först.
4. Gör samma sak med [`coavira-moten.yml`](coavira-moten.yml) och kanalen `#möten`.
5. Lägg gärna till en ikon under **Basic Information → Display Information**.

## 2. Databasen

Kör migrationen `supabase/migrations/20261206000000_v83_slack_bots.sql` (efter v82) i
Supabase (SQL Editor eller `supabase db push`).

## 3. Servern (Vercel – projektet där CRM:et körs)

| Variabel | Värde |
|---|---|
| `SLACK_MEETINGS_WEBHOOK_URL` | Webhooken för Coavira Möten |
| `SLACK_DEV_WEBHOOK_URL` | Webhooken för Dev Helper (valfri på servern) |
| `CRON_SECRET` | Lång slumpad sträng (minst 16 tecken), t.ex. `openssl rand -hex 32` |
| `SECURITY_REPORT_SECRET` | En annan lång slumpad sträng |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | Tjänstkontots JSON-nyckel (se 5) |
| `GOOGLE_CALENDAR_IDS` | Kalendrarna, kommaseparerade, t.ex. `max@coavira.fit,simon@coavira.fit` |
| `GOOGLE_DELEGATION` | `1` med domänomfattande delegering (se 5b) |

Ingen av dem får börja med `NEXT_PUBLIC_`. `SUPABASE_SERVICE_ROLE_KEY` behövs (finns redan).

## 4. GitHub (Settings → Secrets and variables → Actions)

**Secrets**

| Namn | Värde |
|---|---|
| `SLACK_DEV_WEBHOOK_URL` | Webhooken för Dev Helper |
| `CRON_SECRET` | Samma som på servern |
| `SECURITY_REPORT_SECRET` | Samma som på servern |

**Variables**

| Namn | Värde |
|---|---|
| `SLACK_TICK_URL` | `https://<CRM-adressen>/api/crm/slack/tick` |
| `SECURITY_REPORT_URL` | `https://<CRM-adressen>/api/crm/security-report` |
| `SECURITY_CHECK_URLS` | Valfri, standard `https://coavira.fit,https://ptapp2.vercel.app` |

Arbetsflödena gör ingenting förrän respektive hemlighet finns. Prova med
**Actions → Mötesboten / Dev Helper – säkerhetskontroll → Run workflow**.

GitHubs schemalagda körningar kan bli några minuter sena. Påminnelserna tar
hänsyn till det (15-minutersfönstret) och samma sak postas aldrig två gånger.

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

Vid fel: Slack, ett GitHub-ärende märkt `security-check` och en röd varning överst i
adminpanelen. När kontrollerna går igenom igen stängs ärendet och varningen försvinner.

Lokalt: `node scripts/devhelper/run-checks.mjs out.json --offline` och
`node scripts/devhelper/report.mjs out.json --dry-run`.
