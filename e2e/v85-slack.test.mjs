// E2E för Slackbottarna (v83, v85, v86) mot låtsas-Supabase, en låtsas-Slack och ett
// låtsas-Google (inga riktiga anrop): schemalagda rapporter, knapparna
// "Simons möten"/"Max möten" (ephemeral), Dev Helpers kö och /patchnotes.
// v86: samma möte i CRM:et och kalendern visas en gång, och nya kundmöten i
// kalendern ger en notis ("📅 Möte inlagt i kalendern").
//   node e2e/mock-supabase.mjs &
//   Supabase-bygge (NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321 …), startat med:
//     SUPABASE_SERVICE_ROLE_KEY=service-test CRON_SECRET=tick-secret-1234567890 \
//     SECURITY_REPORT_SECRET=report-secret-1234567890 SLACK_WEBHOOK_ALLOW_LOCAL=1 \
//     SLACK_MEETINGS_WEBHOOK_URL=http://localhost:54390/hook SLACK_DEV_WEBHOOK_URL=http://localhost:54390/dev \
//     SLACK_MEETINGS_SIGNING_SECRET=meetings-signing-1234567890 SLACK_DEV_SIGNING_SECRET=dev-signing-1234567890 \
//     SLACK_MEETING_PEOPLE="Simon=simon@coavira.test,Max=max@coavira.test" \
//     GOOGLE_TOKEN_URL=http://localhost:54391/token GOOGLE_API_BASE=http://localhost:54391 \
//     GOOGLE_CALENDAR_IDS=max@coavira.test,simon@coavira.test \
//     GOOGLE_SERVICE_ACCOUNT_JSON="$(cat <tjänstkonto.json>)" npx next start
//   BASE_URL=http://localhost:3000 node e2e/v85-slack.test.mjs
// Domänomfattande delegering: starta servern dessutom med GOOGLE_DELEGATION=1 och
// GOOGLE_CALENDAR_IDS=max@coavira.test,simon@coavira.test,nej@coavira.test och kör
// testet med V85_DELEGATION=1 (nej@coavira.test får "unauthorized_client").
import { createHmac } from "node:crypto"
import http from "node:http"

const base = process.env.BASE_URL ?? "http://localhost:3000"
const SUPA = "http://localhost:54321"
const MEET_SECRET = "meetings-signing-1234567890"
const DEV_SECRET = "dev-signing-1234567890"
const DELEGATION = process.env.V85_DELEGATION === "1"
const ok = (m) => console.log("ok  ", m)
const fail = (m) => {
  console.log("FAIL", m)
  process.exitCode = 1
}
const check = (c, m, detail) => (c ? ok(m) : fail(`${m}${detail === undefined ? "" : ` → ${JSON.stringify(detail).slice(0, 1500)}`}`))
const until = async (fn, ms = 8000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    const v = fn()
    if (v) return v
    await new Promise((r) => setTimeout(r, 50))
  }
  return fn()
}

// ---------------------------------------------------------- låtsas-Slack ---
// /hook = Coavira Möten, /dev = Dev Helper, /resp/<id> = response_url.
const slack = []
let slackStatus = 200
const slackServer = http
  .createServer((req, res) => {
    let b = ""
    req.on("data", (c) => (b += c))
    req.on("end", () => {
      if (slackStatus === 200) slack.push({ path: req.url, ...JSON.parse(b) })
      res.writeHead(slackStatus, { "content-type": "text/plain" })
      res.end(slackStatus === 200 ? "ok" : "invalid_payload")
    })
  })
  .listen(54390)
const posted = (path) => slack.filter((m) => m.path === path)

// --------------------------------------------------------- tider i svensk tid ---
const sthlm = (d) => Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Stockholm", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(d).map((p) => [p.type, p.value]))
const nowParts = sthlm(new Date())
const TODAY = `${nowParts.year}-${nowParts.month}-${nowParts.day}`
const offsetMs = Date.parse(`${TODAY}T${String(Number(nowParts.hour) % 24).padStart(2, "0")}:${nowParts.minute}:00Z`) - Math.floor(Date.now() / 60_000) * 60_000
/** Klockslag svensk tid idag (+ dagar) som ISO. */
const at = (h, m = 0, days = 0) => {
  const [y, mo, d] = TODAY.split("-").map(Number)
  return new Date(Date.UTC(y, mo - 1, d + days, h, m) - offsetMs).toISOString()
}

// --------------------------------------------------------- låtsas-Google ---
const google = { token: 0, auth: [], calendars: [] }
const NEW = new Date(Date.now() - 5 * 60_000).toISOString()
const EVENTS = {
  "max@coavira.test": [
    { id: "g-demo-max", summary: "Demo med Gymkedjan", start: { dateTime: at(10) }, end: { dateTime: at(10, 30) }, hangoutLink: "https://meet.google.com/abc-defg-hij" },
    { id: "g-max", summary: "Max ensam", start: { dateTime: at(14) }, end: { dateTime: at(15) } },
    { id: "g-cancel", status: "cancelled", summary: "Inställt", start: { dateTime: at(12) } },
    { id: "g-next", summary: "Nästa vecka", start: { dateTime: at(9, 0, 8) } },
    // v86: nyss inlagda möten – en kund (extern gäst), ett internt och ett som hör till leaden Leo.
    { id: "g-new-ext", iCalUID: "uid-ext@google.com", summary: "Intro med Studio Puls", created: NEW, start: { dateTime: at(13, 0, 2) }, end: { dateTime: at(13, 30, 2) }, htmlLink: "https://calendar.google.com/event?eid=ext", attendees: [{ email: "max@coavira.test", self: true }, { email: "kund@studiopuls.test" }] },
    { id: "g-new-int", iCalUID: "uid-int@google.com", summary: "Planering", created: NEW, start: { dateTime: at(15, 0, 2) }, attendees: [{ email: "max@coavira.test", self: true }, { email: "simon@coavira.test" }] },
    // v92: inlagt för 20 timmar sedan (mötesboten kördes inte däremellan) – ska ändå ge en notis.
    { id: "g-old-ext", iCalUID: "uid-old@google.com", summary: "Intro med Kund Igår", created: new Date(Date.now() - 20 * 3_600_000).toISOString(), start: { dateTime: at(10, 0, 3) }, end: { dateTime: at(10, 30, 3) }, attendees: [{ email: "max@coavira.test", self: true }, { email: "kund@igar.test" }] },
    { id: "g-leo", iCalUID: "uid-leo@google.com", summary: "Möte med Leo", created: NEW, start: { dateTime: at(9, 0, 1) }, end: { dateTime: at(9, 30, 1) }, hangoutLink: "https://meet.google.com/leo-leo-leo" },
  ],
  "simon@coavira.test": [
    { id: "g-demo-simon", summary: "Demo med Gymkedjan", start: { dateTime: at(10) }, end: { dateTime: at(10, 30) } },
    // v86: samma samtal som CRM:ets "Sanna Samtal" kl. 11 – ska bara synas en gång.
    { id: "g-sanna", summary: "Coavira x Sanna", start: { dateTime: at(11) }, end: { dateTime: at(11, 30) }, hangoutLink: "https://meet.google.com/san-na-san" },
    { id: "g-new-int-s", iCalUID: "uid-int@google.com", summary: "Planering", created: NEW, start: { dateTime: at(15, 0, 2) }, attendees: [{ email: "simon@coavira.test", self: true }, { email: "max@coavira.test" }] },
  ],
}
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
      const u = new URL(req.url, "http://x")
      const cal = decodeURIComponent(u.pathname.split("/calendars/")[1]?.split("/")[0] ?? "")
      google.auth.push(req.headers.authorization)
      google.calendars.push(cal)
      const from = Date.parse(u.searchParams.get("timeMin"))
      const to = Date.parse(u.searchParams.get("timeMax"))
      const items = (EVENTS[cal] ?? []).filter((e) => Date.parse(e.start.dateTime) >= from && Date.parse(e.start.dateTime) < to)
      res.end(JSON.stringify({ summary: cal.split("@")[0], items }))
    })
  })
  .listen(54391)

// --------------------------------------------------------------- hjälpare ---
const AUTH = { authorization: "Bearer tick-secret-1234567890" }
const tick = (q = "", auth = AUTH) => fetch(`${base}/api/crm/slack/tick${q}`, { headers: auth })
const svc = (path, body) =>
  fetch(`${SUPA}/rest/v1/${path}`, { method: "POST", headers: { authorization: "Bearer service-test", apikey: "service-test", "content-type": "application/json" }, body: JSON.stringify(body) })
const state = async () => (await fetch(`${SUPA}/__v83`)).json()
const sign = (secret, body, ts = Math.floor(Date.now() / 1000)) => ({
  "x-slack-request-timestamp": String(ts),
  "x-slack-signature": `v0=${createHmac("sha256", secret).update(`v0:${ts}:${body}`).digest("hex")}`,
  "content-type": "application/x-www-form-urlencoded",
})
let respN = 0
const click = (secret, action, extra = {}) => {
  const responseUrl = `http://localhost:54390/resp/${++respN}`
  const body = new URLSearchParams({ payload: JSON.stringify({ type: "block_actions", user: { id: "U1" }, actions: [action], response_url: responseUrl, ...extra }) }).toString()
  return { path: `/resp/${respN}`, res: fetch(`${base}/api/crm/slack/interactive`, { method: "POST", headers: sign(secret, body), body }) }
}
const command = (text, secret = DEV_SECRET) => {
  const responseUrl = `http://localhost:54390/resp/${++respN}`
  const body = new URLSearchParams({ command: "/patchnotes", text, user_id: "U1", response_url: responseUrl }).toString()
  return { path: `/resp/${respN}`, res: fetch(`${base}/api/crm/slack/commands`, { method: "POST", headers: sign(secret, body), body }) }
}
const buttonsOf = (m) => m.blocks.filter((b) => b.type === "actions").flatMap((b) => b.elements)
const devlog = (body, auth = "Bearer report-secret-1234567890") =>
  fetch(`${base}/api/crm/devlog`, { method: "POST", headers: { authorization: auth, "content-type": "application/json" }, body: JSON.stringify(body) })

try {
  await fetch(`${SUPA}/__reset_v83`)
  await fetch(`${SUPA}/__v83`, {
    method: "POST",
    body: JSON.stringify({
      leads: [
        { id: "lead-sanna", name: "Sanna Samtal", gym: "SATS", city: "Malmö", meeting_at: at(11), owner_email: "simon@coavira.test", owner_name: "Simon", no_show: false },
        { id: "lead-leo", name: "Leo Imorgon", gym: null, city: "Lund", meeting_at: at(9, 0, 1), owner_email: "max@coavira.test", owner_name: "Max", no_show: false },
        // v92: uppföljning i februari, bara bokad i CRM:et (finns inte i kalendern).
        { id: "lead-feb", name: "Frida Februari", gym: "Nordic Wellness", city: "Uppsala", meeting_at: at(14, 0, 60), owner_email: "simon@coavira.test", owner_name: "Simon", no_show: false },
      ],
    }),
  })

  // ------------------------------------------------------------ behörighet ---
  check((await tick("", {})).status === 401, "tick utan nyckel → 401")
  check((await tick("", { authorization: "Bearer fel" })).status === 401, "tick med fel nyckel → 401")

  // ------------------------------------------------------- inget spam ---
  await svc("rpc/slack_enqueue", { p_bot: "meetings", p_kind: "pt_signup", p_key: "pt_signup:u1", p_payload: { name: "Anna PT", city: "Malmö", from_crm: true, lead_id: "lead-anna" } })
  await svc("rpc/slack_enqueue", { p_bot: "meetings", p_kind: "meeting_booked", p_key: "crm:old", p_payload: { source: "crm", name: "Gammal bokning", start: at(13) } })
  const j1 = await (await tick()).json()
  // v86: kalendern läses varje körning – i delegeringsläget syns den ej godkända kalendern som ett fel.
  check((j1.ok || (DELEGATION && j1.errors.every((e) => e.includes("nej@coavira.test")))) && Array.isArray(j1.reports), "tick svarar ok", j1)
  check(posted("/hook").some((m) => m.text.startsWith("🎉 Anna PT")), "nya PT:er annonseras fortfarande")
  check(!slack.some((m) => /Gammal bokning|Nytt samtal|Nytt möte|⏰/.test(JSON.stringify(m))), "enskilda möten postas inte (v85)", slack.map((m) => m.text))
  // v86: notis när ett kundmöte läggs in i kalendern.
  const pings = posted("/hook").filter((m) => m.text.startsWith("📅 Möte inlagt i kalendern"))
  const pj = JSON.stringify(pings)
  check(j1.bookings === 3 && pings.length === 3, "v86/v92: tre nya kundmöten i kalendern ger var sin notis", { bookings: j1.bookings, texts: pings.map((m) => m.text) })
  check(pings.some((m) => m.text.includes("Intro med Kund Igår")), "v92: möte inlagt för 20 timmar sedan missas inte (mötesboten kördes sällan)")
  check(pj.includes("Intro med Studio Puls") && pj.includes("Inte registrerat i CRM:et än") && pj.includes("Öppna i kalendern"), "v86: kundmöte utan lead – påminnelse om Boka samtal", pj)
  check(pj.includes("Samtal: Leo Imorgon (Lund)") && pj.includes("Registrerat i CRM:et") && pj.includes("Bokat av Max") && pj.includes("leo-leo-leo") && !pj.includes("Möte med Leo"), "v86: möte som hör till en lead visas med CRM:ets namn", pj)
  check(!pj.includes("Planering"), "v86: interna möten ger ingen notis")
  check(!JSON.stringify(slack).includes("studiopuls.test") && !JSON.stringify(slack).includes("@coavira.test"), "v86: inga e-postadresser i notiserna")
  check(google.calendars.length > 0, "v86: kalendern lästes")
  const jb = await (await tick("?booking=latest")).json()
  const testPing = posted("/hook").at(-1)
  check(jb.booking?.result === "sent" && testPing.text.startsWith("📅 Möte inlagt i kalendern") && JSON.stringify(testPing).includes("🧪 Testutskick"), "v86: ?booking=latest skickar ett testutskick", jb)
  check(jb.booking.diagnosis?.recent >= 3 && jb.booking.diagnosis.external === 2 && jb.booking.diagnosis.crm === 1 && !JSON.stringify(jb).includes("Leo") && !JSON.stringify(jb).includes("Studio"), "v86: diagnosen har antal men inga namn", jb.booking)
  check((await state()).outbox.find((r) => r.dedupe_key === "crm:old").sent_at !== null, "gamla mötesposter markeras som skickade")
  const before = slack.length
  await tick()
  check(slack.length === before, "andra körningen postar ingenting nytt")

  // -------------------------------------------- v92: bokat i CRM:et ---
  const cb = await (await tick("?crm_booking=lead-feb")).json()
  const febPing = posted("/hook").at(-1)
  check(cb.crmBooking === "sent" && febPing.text.startsWith("📅 Möte bokat i CRM:et: Samtal: Frida Februari (Nordic Wellness, Uppsala)"), "v92: samtal bokat i CRM:et ger en notis direkt (utan kalendern)", { cb, text: febPing?.text })
  check(JSON.stringify(febPing).includes("Bokat av Simon") && JSON.stringify(febPing).includes("Öppna i CRM") && !JSON.stringify(febPing).includes("@coavira.test"), "v92: notisen visar vem som bokade och länkar till CRM:et", febPing)
  const n1 = slack.length
  check((await (await tick("?crm_booking=lead-feb")).json()).crmBooking === "already" && slack.length === n1, "v92: samma bokning ger bara en notis")
  check((await (await tick("?crm_booking=lead-leo")).json()).crmBooking === "already" && slack.length === n1, "v92: mötet som redan annonserats från kalendern ger ingen ny notis")
  check((await (await tick("?crm_booking=okand")).json()).crmBooking === "none", "v92: lead utan kommande tid ger ingen notis")
  await tick()
  check(slack.length === n1, "v92: mötesboten skickar inte CRM-notisen en gång till")

  // -------------------------------------------------------- morgonrapport ---
  const jm = await (await tick("?report=morning")).json()
  const morning = posted("/hook").at(-1)
  if (DELEGATION) {
    check(jm.errors.some((e) => /nej@coavira\.test.*unauthorized.*admin\.google\.com/i.test(e)), "delegering: ej godkänd användare ger tydligt fel", jm.errors)
    check(google.auth.some((a) => a?.sub === "max@coavira.test") && google.auth.includes("Bearer g-token-simon@coavira.test"), "delegering: läser som personen (sub)")
  } else check(jm.ok && jm.report === "sent", "morgonrapporten skickas", jm)
  check(morning?.text === "☀️ Dagens möten: 3 möten", "morgonrapport: 3 möten idag (inställt och i morgon räknas inte)", morning?.text)
  const mj = JSON.stringify(morning)
  check(mj.includes("Simon 2 · Max 2") && mj.includes("Demo med Gymkedjan") && mj.includes("Samtal: Sanna Samtal") && !mj.includes("Leo Imorgon"), "morgonrapport: per person och dagens möten", mj)
  check(JSON.stringify(buttonsOf(morning).map((b) => [b.text.text, b.action_id])) === JSON.stringify([["Simons möten", "meetings_person:simon"], ["Max möten", "meetings_person:max"]]), "knapparna Simons möten / Max möten", buttonsOf(morning))
  check(!mj.includes("@coavira.test"), "inga e-postadresser i Slack")
  check(mj.includes("Demo med Gymkedjan") && mj.split("Demo med Gymkedjan").length === 2, "samma möte i två kalendrar visas en gång")
  check(mj.split("Sanna").length === 2 && mj.includes("Samtal: Sanna Samtal") && !mj.includes("Coavira x Sanna") && mj.includes("san-na-san"), "v86: samtalet i CRM:et och kalendern visas en gång – som CRM-samtalet, med kalenderns videolänk", mj)

  // ------------------------------------------------------------ knapparna ---
  const [simonBtn, maxBtn] = buttonsOf(morning)
  const hookCount = posted("/hook").length
  const c1 = click(MEET_SECRET, { action_id: simonBtn.action_id, value: simonBtn.value })
  const t0 = Date.now()
  const r1 = await c1.res
  check(r1.status === 200 && Date.now() - t0 < 3000, "knappen kvitteras direkt (under 3 s)", Date.now() - t0)
  const e1 = await until(() => posted(c1.path)[0])
  check(e1?.response_type === "ephemeral" && e1.replace_original === false, "svaret är ephemeral – bara den som klickade ser det", e1)
  const e1j = JSON.stringify(e1)
  check(e1?.text === "Simons möten: 2 möten" && e1j.includes("Demo med Gymkedjan") && e1j.includes("Sanna Samtal") && !e1j.includes("Max ensam"), "Simons möten filtreras fram", e1)
  check(posted("/hook").length === hookCount, "inget postas i kanalen")
  const c2 = click(MEET_SECRET, { action_id: maxBtn.action_id, value: JSON.stringify({ p: "max", s: "day", d: "2026-01-01" }) })
  await c2.res
  const e2 = await until(() => posted(c2.path)[0])
  check(e2?.text === "Max möten: inga" && JSON.stringify(e2).includes("Max har inga möten bokade den dagen"), "0 möten hanteras", e2)
  const c3 = click(MEET_SECRET, { action_id: "meetings_person:okand", value: JSON.stringify({ p: "okand", s: "day", d: TODAY }) })
  await c3.res
  check(JSON.stringify(await until(() => posted(c3.path)[0])).includes("finns inte längre"), "okänd person ger ett tydligt svar")
  const bad = click("fel-hemlighet-1234567890", { action_id: simonBtn.action_id, value: simonBtn.value })
  check((await bad.res).status === 401, "fel signatur → 401")
  const body = new URLSearchParams({ payload: "{}" }).toString()
  check((await fetch(`${base}/api/crm/slack/interactive`, { method: "POST", headers: sign(MEET_SECRET, body, Math.floor(Date.now() / 1000) - 600), body })).status === 401, "gammal tidsstämpel → 401")
  const wrongApp = click(DEV_SECRET, { action_id: simonBtn.action_id, value: simonBtn.value })
  await wrongApp.res
  await new Promise((r) => setTimeout(r, 500))
  check(!posted(wrongApp.path).length, "Dev Helper kan inte trycka på mötesbotens knappar")

  // ------------------------------------------------- söndag och fredag ---
  const js = await (await tick("?report=sunday")).json()
  const sunday = posted("/hook").at(-1)
  check(js.report === "sent" && sunday.text.startsWith("🗓️ Veckoöversikt"), "söndagsrapporten skickas", js)
  check(buttonsOf(sunday).length === 2 && JSON.parse(buttonsOf(sunday)[0].value).s === "week", "söndagens knappar gäller kommande vecka")
  const jf = await (await tick("?report=friday")).json()
  const friday = posted("/hook").at(-1)
  const fj = JSON.stringify(friday)
  check(jf.report === "sent" && friday.text.startsWith("📊 Veckoanalys"), "veckoanalysen skickas", jf)
  check(fj.includes("Ny lead → Kvalificerad: *3*") && fj.includes("Nya leads: *4*") && fj.includes("*Simon:*") && fj.includes("*Max:*"), "veckoanalys: genomförda möten per person + pipelinen", fj)
  check((await (await tick("?report=okand")).json()).report === "unknown", "okänd rapport avvisas")

  // ----------------------------------------------- Dev Helpers mellanlagring ---
  check((await devlog({ type: "changes", title: "x" }, "Bearer fel")).status === 401, "devlog med fel nyckel → 401")
  check((await devlog({ type: "security", title: "x" })).status === 400, "devlog: säkerhet bara via säkerhetsrapporten")
  check((await devlog({ type: "changes", title: "x", url: "javascript:alert(1)" })).status === 400, "devlog: bara https-länkar")
  const release = { type: "release", title: "v85: Rapporter", body: "*Bättre* bottar", items: [{ text: "fix: knappar", url: "https://github.com/o/r/commit/1" }], url: "https://github.com/o/r/blob/abc/README.md", commit: "abc1234" }
  check((await devlog(release)).status === 200, "ny version sparas")
  check((await devlog(release)).status === 200 && (await state()).outbox.filter((r) => r.kind === "devlog").length === 1, "samma version två gånger sparas en gång")
  const report = (b) => fetch(`${base}/api/crm/security-report`, { method: "POST", headers: { authorization: "Bearer report-secret-1234567890", "content-type": "application/json" }, body: JSON.stringify(b) })
  const failRun = { status: "fail", checks: [{ name: "npm audit", status: "fail", detail: "1 high" }, { name: "RLS", status: "pass" }], commit: "abc1234", run_url: "https://github.com/o/r/actions/runs/1" }
  check((await report({ ...failRun, extra: 1 })).status === 400, "säkerhetsrapport: okända fält avvisas")
  const r5 = await (await report(failRun)).json()
  check(r5.recorded && r5.previous === null && r5.queued, "säkerhetskontrollen sparas och köas", r5)
  await tick()
  check(!posted("/dev").length, "Dev Helper postar inget direkt efter en kontroll")

  // --------------------------------------------------------- /patchnotes ---
  const st = await (await command("status").res).json()
  check(st.response_type === "ephemeral" && st.text.includes("2 händelser väntar"), "/patchnotes status", st)
  const pv = await (await command("preview").res).json()
  check(pv.response_type === "ephemeral" && JSON.stringify(pv).includes('"action_id":"patchnotes_send"') && JSON.stringify(pv).includes("v85: Rapporter"), "/patchnotes preview med knapp", pv)
  check((await command("", MEET_SECRET).res).status === 401, "/patchnotes kräver Dev Helpers signatur")
  const send = click(DEV_SECRET, { action_id: "patchnotes_send", value: "send" })
  await send.res
  const done = await until(() => posted(send.path)[0])
  const notes = posted("/dev")
  check(notes.length === 1 && notes[0].text.startsWith("📝 Patch Notes") && JSON.stringify(notes[0]).includes("🛡️ *Säkerhetskontroller:*") && JSON.stringify(notes[0]).includes("🐛 *Fixar*"), "Patch Notes postas i kanalen som ett meddelande", notes)
  check(done?.replace_original === true && done.text.includes("2 händelser"), "förhandsvisningen ersätts med en bekräftelse", done)
  check((await state()).outbox.filter((r) => r.kind === "devlog").every((r) => r.sent_at), "kön markeras som skickad")
  const again = command("")
  check((await (await again.res).json()).text.includes("Sammanställer"), "/patchnotes kvitteras direkt")
  check(JSON.stringify(await until(() => posted(again.path)[0])).includes("Inga nya händelser"), "inga dubbletter nästa gång")
  check(posted("/dev").length === 1, "inget nytt postat")

  await devlog({ type: "changes", title: "1 ny ändring på main", items: [{ text: "Snabbare listor", url: "https://github.com/o/r/commit/2" }], commit: "def5678" })
  slackStatus = 500
  const down = command("")
  await down.res
  await new Promise((r) => setTimeout(r, 1500))
  slackStatus = 200
  check((await state()).outbox.filter((r) => r.kind === "devlog" && !r.sent_at).length === 1, "Slack nere: händelsen läggs tillbaka i kön")
  const jp = await (await tick("?report=patchnotes")).json()
  check(jp.report === "sent" && posted("/dev").length === 2 && JSON.stringify(posted("/dev")[1]).includes("Snabbare listor"), "skickas nästa gång", jp)
  check((await (await tick("?report=patchnotes")).json()).report === "empty", "tom kö: inga Patch Notes")

  // ------------------------------------------- schemalagt (styrd klocka) ---
  // Förra veckans datum: kön ser rapporter "från framtiden" som inaktuella.
  const hooks = posted("/hook").length
  const s1 = await (await tick("?now=2026-11-27T06:05:00Z")).json() // fre 07:05 svensk tid
  check(JSON.stringify(s1.reports) === JSON.stringify(["report:morning:2026-11-27"]) && s1.sent >= 1, "fre 07:05: morgonrapporten köas och skickas", s1)
  check(posted("/hook").length === hooks + 1 && posted("/hook").at(-1).text.startsWith("☀️ Dagens möten"), "en morgonrapport i kanalen")
  const s2 = await (await tick("?now=2026-11-27T06:15:00Z")).json()
  check(s2.reports.length === 0 && posted("/hook").length === hooks + 1, "nästa körning: ingen dubblett", s2)
  check((await (await tick("?now=2026-11-27T09:05:00Z")).json()).reports.length === 0, "10:05: utanför fönstret")
  await devlog({ type: "fix", title: "Rättar knapparna", commit: "fed0001" })
  const s3 = await (await tick("?now=2026-11-27T15:10:00Z")).json() // fre 16:10
  check(JSON.stringify(s3.reports) === JSON.stringify(["report:patchnotes:2026-11-27"]) && posted("/dev").at(-1).text.includes("1 fix"), "fre 16:10: Patch Notes på schema", s3)
  check((await (await tick("?now=2026-11-27T15:20:00Z")).json()).reports.length === 0, "Patch Notes en gång per dag")
  const s4 = await (await tick("?now=2026-11-27T19:05:00Z")).json()
  check(JSON.stringify(s4.reports) === JSON.stringify(["report:friday:2026-11-27"]) && posted("/hook").at(-1).text.startsWith("📊 Veckoanalys"), "fre 20:05: veckoanalysen", s4)
  const s5 = await (await tick("?now=2026-11-29T17:05:00Z")).json()
  check(JSON.stringify(s5.reports) === JSON.stringify(["report:sunday:2026-11-29"]) && posted("/hook").at(-1).text.startsWith("🗓️ Veckoöversikt"), "sön 18:05: söndagsrapporten", s5)
  check((await (await tick("?now=2026-11-28T06:05:00Z")).json()).reports.length === 0, "lördag: ingen morgonrapport")

  // ------------------------------------------------------- testmeddelande ---
  const jt = await (await tick("?test=1")).json()
  check(jt.test === "sent" && posted("/hook").at(-1)?.text === "🧪 Testmeddelande från Coavira Möten", "testmeddelande postas", jt)
  check(slack.filter((m) => !m.path.startsWith("/resp")).every((m) => m.unfurl_links === false && Array.isArray(m.blocks)), "Block Kit utan förhandsvisningar")
} finally {
  if (process.env.V85_DUMP) (await import("node:fs")).writeFileSync(process.env.V85_DUMP, JSON.stringify(slack, null, 2))
  slackServer.close()
  googleServer.close()
}
