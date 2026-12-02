// E2E för v83: mötesbotens tick-rutt och säkerhetsrapporten mot låtsas-Supabase,
// en låtsas-Slack och ett låtsas-Google (inga riktiga anrop).
//   node e2e/mock-supabase.mjs &
//   Supabase-bygge (NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321 …), startat med:
//     SUPABASE_SERVICE_ROLE_KEY=service-test CRON_SECRET=tick-secret-1234567890 \
//     SECURITY_REPORT_SECRET=report-secret-1234567890 SLACK_WEBHOOK_ALLOW_LOCAL=1 \
//     SLACK_MEETINGS_WEBHOOK_URL=http://localhost:54390/hook GOOGLE_TOKEN_URL=http://localhost:54391/token \
//     GOOGLE_API_BASE=http://localhost:54391 GOOGLE_CALENDAR_IDS=max@coavira.test \
//     GOOGLE_SERVICE_ACCOUNT_JSON="$(cat <tjänstkonto.json>)" npx next start
//   BASE_URL=http://localhost:3000 node e2e/v83-slack.test.mjs
// Domänomfattande delegering: starta servern dessutom med GOOGLE_DELEGATION=1 och
// GOOGLE_CALENDAR_IDS=max@coavira.test,nej@coavira.test och kör testet med V83_DELEGATION=1.
// (nej@coavira.test får "unauthorized_client" av låtsas-Google.)
import http from "node:http"

const base = process.env.BASE_URL ?? "http://localhost:3000"
const SUPA = "http://localhost:54321"
const ok = (m) => console.log("ok  ", m)
const fail = (m) => {
  console.log("FAIL", m)
  process.exitCode = 1
}
const check = (c, m, detail) => (c ? ok(m) : fail(`${m}${detail === undefined ? "" : ` → ${JSON.stringify(detail)}`}`))

// ---------------------------------------------------------- låtsas-Slack ---
const slack = []
let slackStatus = 200
const slackServer = http
  .createServer((req, res) => {
    let b = ""
    req.on("data", (c) => (b += c))
    req.on("end", () => {
      if (slackStatus === 200) slack.push(JSON.parse(b))
      res.writeHead(slackStatus, { "content-type": "text/plain" })
      res.end(slackStatus === 200 ? "ok" : "invalid_payload")
    })
  })
  .listen(54390)

// --------------------------------------------------------- låtsas-Google ---
// Fasta tider (hela minuter), som i en riktig kalender.
const T0 = Math.floor(Date.now() / 60_000) * 60_000
const inH = (h) => new Date(T0 + h * 3_600_000).toISOString()
const CREATED = new Date().toISOString()
const DELEGATION = process.env.V83_DELEGATION === "1"
const google = { token: 0, events: 0, auth: [], calendars: [] }
const googleServer = http
  .createServer((req, res) => {
    let b = ""
    req.on("data", (c) => (b += c))
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" })
      if (req.url === "/token") {
        google.token++
        const assertion = new URLSearchParams(b).get("assertion") ?? ""
        const claims = JSON.parse(Buffer.from(assertion.split(".")[1] ?? "", "base64url").toString() || "{}")
        google.auth.push(claims)
        if (claims.sub === "nej@coavira.test") {
          res.statusCode = 401
          return res.end(JSON.stringify({ error: "unauthorized_client", error_description: "Client is unauthorized to retrieve access tokens using this method" }))
        }
        return res.end(JSON.stringify({ access_token: claims.sub ? `g-token-${claims.sub}` : "g-token", expires_in: 3600 }))
      }
      google.events++
      google.auth.push(req.headers.authorization)
      google.calendars.push(decodeURIComponent(req.url.split("/calendars/")[1]?.split("/")[0] ?? ""))
      res.end(
        JSON.stringify({
          summary: "Max",
          items: [
            { id: "g-new", summary: "Demo med Gymkedjan", created: CREATED, start: { dateTime: inH(3) }, end: { dateTime: inH(3.5) }, hangoutLink: "https://meet.google.com/abc-defg-hij", attendees: [{ self: true, responseStatus: "accepted" }, {}] },
            { id: "g-old", summary: "Gammalt möte", created: "2026-01-01T00:00:00Z", start: { dateTime: inH(5) } },
            { id: "g-cancel", status: "cancelled", summary: "Inställt", created: CREATED, start: { dateTime: inH(4) } },
          ],
        })
      )
    })
  })
  .listen(54391)

const tick = (auth = "Bearer tick-secret-1234567890") => fetch(`${base}/api/crm/slack/tick`, { headers: auth ? { authorization: auth } : {} })
const svc = (path, body) =>
  fetch(`${SUPA}/rest/v1/${path}`, { method: "POST", headers: { authorization: "Bearer service-test", apikey: "service-test", "content-type": "application/json" }, body: JSON.stringify(body) })
const state = async () => (await fetch(`${SUPA}/__v83`)).json()

try {
  await fetch(`${SUPA}/__reset_v83`)

  // ------------------------------------------------------------ behörighet ---
  check((await tick(null)).status === 401, "tick utan nyckel → 401")
  check((await tick("Bearer fel")).status === 401, "tick med fel nyckel → 401")

  // En PT från CRM:et har skapat konto (databasens trigger lägger det i kön).
  await svc("rpc/slack_enqueue", { p_bot: "meetings", p_kind: "pt_signup", p_key: "pt_signup:u1", p_payload: { name: "Anna PT", city: "Malmö", from_crm: true, lead_id: "lead-anna", instagram: "anna.pt", gym: "SATS" } })

  // ---------------------------------------------------------- första körningen ---
  const r1 = await tick()
  const j1 = await r1.json()
  if (DELEGATION) {
    check(r1.status === 200 && !j1.ok && j1.errors.length === 1 && /nej@coavira\.test.*unauthorized.*admin\.google\.com/i.test(j1.errors[0]), "delegering: ej godkänd användare ger tydligt fel", j1.errors)
    check(google.auth.some((a) => a?.sub === "max@coavira.test") && google.auth.includes("Bearer g-token-max@coavira.test"), "delegering: läser som personen (sub)", google.auth)
    check(JSON.stringify(google.calendars) === JSON.stringify(["max@coavira.test"]), "delegering: övriga kalendrar läses ändå", google.calendars)
  } else check(r1.status === 200 && j1.ok, "tick svarar ok", j1)
  check(j1.meetings === 4, "läser CRM-samtal och kalendermöten (inställda räknas inte)", j1.meetings)
  const texts = slack.map((m) => m.text)
  check(texts.some((t) => t.startsWith("🎉 Anna PT från CRM:et")), "PT från CRM:et annonseras", texts)
  check(texts.some((t) => t === "📅 Nytt möte: Demo med Gymkedjan " + t.split("Gymkedjan ")[1]), "nytt kalendermöte annonseras", texts)
  check(!texts.some((t) => /Gammalt möte|Inställt/.test(t) && t.startsWith("📅")), "gamla och inställda möten annonseras inte")
  check(texts.some((t) => /^⏰ Om (9|10) min: Samtal: Sanna Snart/.test(t)), "påminnelse 15 min innan CRM-samtalet", texts)
  const signup = slack.find((m) => m.text.startsWith("🎉"))
  check(JSON.stringify(signup).includes("/admin/leads?lead=lead-anna"), "knappen öppnar leaden i CRM:et")
  check(slack.every((m) => m.unfurl_links === false && Array.isArray(m.blocks)), "Block Kit utan förhandsvisningar")
  if (!DELEGATION) check(google.token === 1 && google.auth.some((a) => a === "Bearer g-token") && google.auth[0]?.scope?.endsWith("calendar.readonly") && !google.auth[0]?.sub, "Google: tjänstkonto med läsbehörighet", google.auth[0])
  const sthlm = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Stockholm", hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false }).formatToParts(new Date())
  const part = (t) => sthlm.find((p) => p.type === t)?.value
  const mins = Number(part("hour")) * 60 + Number(part("minute"))
  const digestTime = !["Sat", "Sun"].includes(part("weekday")) && mins >= 450 && mins < 720
  check(texts.some((t) => t.startsWith("Dagens möten")) === digestTime, `dagens möten bara vardagar 07:30–12:00 (${digestTime ? "nu" : "inte nu"})`)

  // ------------------------------------------------------ inga dubbletter ---
  const before = slack.length
  const j2 = await (await tick()).json()
  check(j2.sent === 0 && slack.length === before, "andra körningen postar ingenting nytt", j2)

  // ------------------------------------------------- inaktuella poster ---
  await svc("rpc/slack_enqueue", { p_bot: "meetings", p_kind: "meeting_reminder", p_key: "remind:old", p_payload: { source: "crm", id: "x", title: "Gammal", start: inH(-2) } })
  // Backdatera posten två timmar via låtsas-Supabase.
  await fetch(`${SUPA}/rest/v1/slack_outbox?id=eq.${(await state()).outbox.at(-1).id}`, {
    method: "PATCH",
    headers: { authorization: "Bearer service-test", apikey: "service-test", "content-type": "application/json" },
    body: JSON.stringify({ created_at: inH(-2) }),
  })
  const j3 = await (await tick()).json()
  check(j3.skipped === 1 && !slack.some((m) => m.text.includes("Gammal")), "inaktuell påminnelse postas inte", j3)

  // ------------------------------------------------------ Slack nere ---
  slackStatus = 500
  await svc("rpc/slack_enqueue", { p_bot: "meetings", p_kind: "pt_signup", p_key: "pt_signup:u2", p_payload: { name: "Bo Okänd", from_crm: false } })
  const j4 = await (await tick()).json()
  const row = (await state()).outbox.find((r) => r.dedupe_key === "pt_signup:u2")
  check(!j4.ok && row.sent_at === null && row.attempts === 1 && /500/.test(row.last_error), "Slack nere: försöks igen senare", row)
  slackStatus = 200
  await tick()
  check(slack.some((m) => m.text.startsWith("👋 Ny PT registrerad: Bo Okänd")), "skickas när Slack svarar igen")

  // ------------------------------------------------------- testmeddelande ---
  const jt = await (await fetch(`${base}/api/crm/slack/tick?test=1`, { headers: { authorization: "Bearer tick-secret-1234567890" } })).json()
  check(jt.test === "sent" && slack.at(-1)?.text === "🧪 Testmeddelande från Coavira Möten", "testmeddelande postas", jt)

  // -------------------------------------------------- säkerhetsrapporten ---
  const report = (body, auth = "Bearer report-secret-1234567890") =>
    fetch(`${base}/api/crm/security-report`, { method: "POST", headers: { authorization: auth, "content-type": "application/json" }, body: JSON.stringify(body) })
  const failRun = { status: "fail", checks: [{ name: "npm audit", status: "fail", detail: "1 high" }, { name: "RLS", status: "pass" }], commit: "abc1234", run_url: "https://github.com/o/r/actions/runs/1" }
  check((await report(failRun, "Bearer fel")).status === 401, "rapport med fel nyckel → 401")
  check((await report({ ...failRun, extra: 1 })).status === 400, "okända fält avvisas")
  check((await report({ ...failRun, run_url: "javascript:alert(1)" })).status === 400, "bara https-länkar")
  const r5 = await (await report(failRun)).json()
  check(r5.recorded && r5.previous === null, "misslyckad körning sparas", r5)
  const r6 = await (await report({ status: "pass", checks: [{ name: "RLS", status: "pass" }] })).json()
  check(r6.previous === "fail", "grön körning ser att det var rött innan", r6)
  check((await state()).runs.length === 2, "två körningar i databasen")
} finally {
  // V83_DUMP=<fil>: spara meddelandena (för förhandsgranskning).
  if (process.env.V83_DUMP) (await import("node:fs")).writeFileSync(process.env.V83_DUMP, JSON.stringify(slack, null, 2))
  slackServer.close()
  googleServer.close()
}
