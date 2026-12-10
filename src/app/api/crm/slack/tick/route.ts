import { connection, NextResponse, type NextRequest } from "next/server"

import { crmUrl, isCrmDeployment } from "@/lib/deployment"
import { safeEqual } from "@/lib/slack/auth"
import { loadCrmMeetings, loadMeetings, releaseDevlog } from "@/lib/slack/data"
import { calendarIds, fetchCalendarMeetings } from "@/lib/slack/google-calendar"
import { announceCrmBooking, calendarPingsOff } from "@/lib/slack/announce"
import { bookingDiagnosis, bookingMessage, bookingsToAnnounce, calendarBookingKey, crmBookingKey } from "@/lib/slack/merge"
import { renderOutbox, testMessage } from "@/lib/slack/messages"
import { meetingPeople, ownerNames } from "@/lib/slack/people"
import { buildReport } from "@/lib/slack/run-report"
import { dueReports, REPORT_KINDS, REPORT_WINDOW_HOURS, reportConfig, stockholmParts, type ReportKind } from "@/lib/slack/schedule"
import { signingProblem } from "@/lib/slack/verify"
import { postToSlack, webhookProblem, webhookUrl, type Bot } from "@/lib/slack/send"
import { createSupabaseAdmin, hasServiceRole } from "@/lib/supabase/admin"
import { isSupabaseEnabled } from "@/lib/supabase/config"
import { APP_URL } from "@/lib/site"

/**
 * GET /api/crm/slack/tick – Slackbottarnas hjärtslag. Schemaläggs (GitHub
 * Actions var 10:e minut, .github/workflows/slack-tick.yml) med
 *   Authorization: Bearer <CRON_SECRET>
 * v85: inga inlägg om enskilda möten. Varje körning:
 *   1. kollar om en rapport ska ut (svensk tid, se schedule.ts): morgonrapport,
 *      söndagsrapport, veckoanalys (Coavira Möten) eller Patch Notes (Dev Helper).
 *      Rapporten byggs bara om den inte redan finns i slack_outbox för dagen.
 *   2. v86: ger en notis ("📅 Möte inlagt i kalendern") för kundmöten som lagts in
 *      i Google Kalender sedan förra körningen (externa gäster eller en lead i
 *      CRM:et). Varje händelse annonseras en gång. SLACK_CALENDAR_PINGS=off stänger av.
 *   3. skickar det som väntar i kön (rapporter, nya/aktiverade PT:er, notiserna).
 *      Dev Helpers händelser (kind = 'devlog') ligger kvar tills Patch Notes.
 * ?report=morning|sunday|friday|patchnotes skickar en rapport direkt (test).
 * ?test=1 skickar ett testmeddelande till mötes-kanalen.
 * ?booking=latest (v86) skickar notisen för det senast inlagda kundmötet (de senaste
 *   14 dagarna) som ett testutskick, och svarar med en diagnos utan namn.
 * Utan CRON_SECRET är rutten avstängd (404).
 */
export const maxDuration = 60

const MAX_ATTEMPTS = 5

/** Poster som inte längre är aktuella skickas inte (t.ex. när en bot slås på i efterhand). */
const STALE_MS: Record<string, number> = { rendered: REPORT_WINDOW_HOURS * 3_600_000, calendar_booked: REPORT_WINDOW_HOURS * 3_600_000 }
/**
 * v86: händelser som lagts in i kalendern så här långt bakåt ger en notis (täcker missade körningar).
 * v92: 2 dygn i stället för 3 timmar – GitHub kör schemat bara några gånger per dygn, så
 * möten som lades in mellan två körningar missades. Varje möte annonseras ändå en gång (kön).
 */
const BOOKING_LOOKBACK_MS = 48 * 3_600_000
/** …och som börjar inom så här lång tid. */
const BOOKING_AHEAD_MS = 180 * 86_400_000
/** ?booking=latest letar så här långt bakåt. */
const BOOKING_TEST_LOOKBACK_MS = 14 * 86_400_000
const DEFAULT_STALE_MS = 3 * 86_400_000

type Row = { id: string; bot: Bot; kind: string; payload: Record<string, unknown>; attempts: number; created_at: string }

export async function GET(request: NextRequest) {
  // Körs alltid på begäran – aldrig förrenderad vid bygget (Cache Components).
  await connection()
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret || secret.length < 16) return NextResponse.json({ error: "Inte påslagen" }, { status: 404 })
  if (!safeEqual(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) return NextResponse.json({ error: "Obehörig" }, { status: 401 })
  if (!isSupabaseEnabled || !hasServiceRole()) return NextResponse.json({ error: "Supabase saknas" }, { status: 503 })

  const db = createSupabaseAdmin()
  // Testerna kan styra klockan (?now=…), bara med SLACK_WEBHOOK_ALLOW_LOCAL=1 (aldrig i produktion).
  const fakeNow = process.env.SLACK_WEBHOOK_ALLOW_LOCAL === "1" ? Date.parse(request.nextUrl.searchParams.get("now") ?? "") : NaN
  const now = Number.isFinite(fakeNow) ? new Date(fakeNow) : new Date()
  const errors: string[] = []
  const crmBase = crmUrl() ?? (isCrmDeployment() ? request.nextUrl.origin : APP_URL)
  const bots = (["meetings", "dev"] as const).filter((b) => webhookUrl(b))
  const today = stockholmParts(now).date
  const reports: string[] = []

  // 1. Schemalagda rapporter – bara för bottar med webhook och bara en gång per dag.
  const due = dueReports(now, reportConfig()).filter((r) => (bots as readonly Bot[]).includes(r.bot))
  if (due.length) {
    const { data: done, error } = await db.from("slack_outbox").select("dedupe_key").in("dedupe_key", due.map((r) => r.key))
    if (error) errors.push(`kö: ${error.message}`)
    const sentKeys = new Set(((done ?? []) as { dedupe_key: string }[]).map((r) => r.dedupe_key))
    for (const r of error ? [] : due.filter((d) => !sentKeys.has(d.key))) {
      const built = await buildReport(db, r.kind, r.date, now, crmBase)
      errors.push(...built.errors)
      if (!built.message) continue // t.ex. Patch Notes utan nya händelser
      const { error: qErr } = await db.rpc("slack_enqueue", { p_bot: r.bot, p_kind: "rendered", p_key: r.key, p_payload: built.message })
      if (qErr) {
        errors.push(`kö: ${qErr.message}`)
        await releaseDevlog(db, built.devlogIds ?? [], `kunde inte köas: ${qErr.message}`)
      } else reports.push(r.key)
    }
  }

  // ?report=… (Run workflow → "Skicka en rapport nu"): bygg och posta direkt.
  const forced = request.nextUrl.searchParams.get("report")
  let forcedResult: "sent" | "empty" | "no_webhook" | "failed" | "unknown" | undefined
  if (forced) {
    const kind = REPORT_KINDS.find((k) => k === forced) as ReportKind | undefined
    const bot: Bot = kind === "patchnotes" ? "dev" : "meetings"
    const url = webhookUrl(bot)
    if (!kind) forcedResult = "unknown"
    else if (!url) forcedResult = "no_webhook"
    else {
      const built = await buildReport(db, kind, today, now, crmBase)
      errors.push(...built.errors)
      if (!built.message) forcedResult = "empty"
      else {
        try {
          await postToSlack(url, built.message)
          forcedResult = "sent"
        } catch (e) {
          forcedResult = "failed"
          const msg = e instanceof Error ? e.message : String(e)
          errors.push(msg)
          await releaseDevlog(db, built.devlogIds ?? [], msg)
        }
      }
    }
  }

  // 2. v86: notis när ett kundmöte läggs in i kalendern.
  /** Kundmöten som nyligen lagts in i kalendern (var och en postas bara en gång). */
  let bookings = 0
  if ((bots as readonly Bot[]).includes("meetings") && calendarIds().length && !calendarPingsOff()) {
    const until = new Date(now.getTime() + BOOKING_AHEAD_MS)
    const since = new Date(now.getTime() - BOOKING_LOOKBACK_MS)
    try {
      const cal = await fetchCalendarMeetings(now, until, { updatedMin: since })
      errors.push(...cal.errors.map((e) => `kalender ${e}`))
      // CRM:et läses bara när något nytt har lagts in i kalendern.
      const fresh = cal.meetings.some((m) => !m.allDay && m.created && Date.parse(m.created) >= since.getTime() && Date.parse(m.start) > now.getTime())
      if (fresh) {
        const crm = await loadCrmMeetings(db, new Date(now.getTime() - 86_400_000), until)
        if (crm.error) errors.push(crm.error)
        const people = meetingPeople()
        const found = bookingsToAnnounce(cal.meetings, crm.meetings, now, BOOKING_LOOKBACK_MS)
        // v92: ett möte som hör till en lead har samma nyckel som notisen från CRM:et ("Boka samtal"),
        // och ett möte som redan annonserats (även under den gamla nyckeln) annonseras inte igen.
        const keysOf = (f: (typeof found)[number]) => (f.lead ? [crmBookingKey(f.lead), calendarBookingKey(f.meeting)] : [calendarBookingKey(f.meeting)])
        const { data: done, error: dErr } = found.length ? await db.from("slack_outbox").select("dedupe_key").in("dedupe_key", found.flatMap(keysOf)) : { data: [], error: null }
        if (dErr) errors.push(`kö: ${dErr.message}`)
        const announced = new Set(((done ?? []) as { dedupe_key: string }[]).map((r) => r.dedupe_key))
        for (const f of dErr ? [] : found) {
          const keys = keysOf(f)
          if (keys.some((k) => announced.has(k))) continue
          const message = bookingMessage({ meeting: f.meeting, lead: f.lead, who: ownerNames(f.meeting.owners, people), crmBase })
          const { error } = await db.rpc("slack_enqueue", { p_bot: "meetings", p_kind: "calendar_booked", p_key: keys[0], p_payload: message })
          if (error) errors.push(`kö: ${error.message}`)
          else {
            bookings++
            keys.forEach((k) => announced.add(k))
          }
        }
      }
    } catch (e) {
      errors.push(`kalender: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  // v92: testerna kan prova CRM-notisen (samma som "Boka samtal" gör), aldrig i produktion.
  const crmTest = process.env.SLACK_WEBHOOK_ALLOW_LOCAL === "1" ? request.nextUrl.searchParams.get("crm_booking") : null
  const crmBooking = crmTest ? await announceCrmBooking(db, crmTest, { now, crmBase }) : undefined
  if (crmBooking?.error) errors.push(crmBooking.error)

  // ?booking=latest (Run workflow → "Testa kalendernotisen"): senaste kundmötet, direkt.
  let bookingTest: { result: "sent" | "none" | "no_webhook" | "no_calendar" | "failed"; diagnosis?: ReturnType<typeof bookingDiagnosis> } | undefined
  if (request.nextUrl.searchParams.get("booking") === "latest") {
    const url = webhookUrl("meetings")
    if (!url) bookingTest = { result: "no_webhook" }
    else if (!calendarIds().length) bookingTest = { result: "no_calendar" }
    else {
      try {
        const until = new Date(now.getTime() + BOOKING_AHEAD_MS)
        const cal = await fetchCalendarMeetings(now, until, { updatedMin: new Date(now.getTime() - BOOKING_TEST_LOOKBACK_MS) })
        errors.push(...cal.errors.map((e) => `kalender ${e}`))
        const crm = await loadCrmMeetings(db, new Date(now.getTime() - 86_400_000), until)
        if (crm.error) errors.push(crm.error)
        const diagnosis = bookingDiagnosis(cal.meetings, crm.meetings, now, BOOKING_TEST_LOOKBACK_MS)
        const latest = bookingsToAnnounce(cal.meetings, crm.meetings, now, BOOKING_TEST_LOOKBACK_MS).sort((a, b) => Date.parse(b.meeting.created ?? "") - Date.parse(a.meeting.created ?? ""))[0]
        if (!latest) bookingTest = { result: "none", diagnosis }
        else {
          await postToSlack(url, bookingMessage({ meeting: latest.meeting, lead: latest.lead, who: ownerNames(latest.meeting.owners, meetingPeople()), crmBase, test: true }))
          bookingTest = { result: "sent", diagnosis }
        }
      } catch (e) {
        bookingTest = { result: "failed" }
        errors.push(e instanceof Error ? e.message : String(e))
      }
    }
  }

  // 3. Skicka det som väntar – bara till bottar som är inställda (övriga väntar).
  const { count: waiting } = await db
    .from("slack_outbox")
    .select("id", { count: "exact", head: true })
    .is("sent_at", null)
    .neq("kind", "devlog")
    .lt("attempts", MAX_ATTEMPTS)
    .not("bot", "in", `(${bots.join(",") || "none"})`)
  const { data: pending, error: qErr } = await db
    .from("slack_outbox")
    .select("id, bot, kind, payload, attempts, created_at")
    .is("sent_at", null)
    .neq("kind", "devlog")
    .in("bot", bots.length ? bots : ["none"])
    .lt("attempts", MAX_ATTEMPTS)
    .order("created_at")
    .limit(25)
  if (qErr) errors.push(`kö: ${qErr.message}`)
  let sent = 0
  let skipped = 0
  for (const row of (pending ?? []) as Row[]) {
    const url = webhookUrl(row.bot)
    if (!url) continue
    if (now.getTime() - Date.parse(row.created_at) > (STALE_MS[row.kind] ?? DEFAULT_STALE_MS)) {
      await db.from("slack_outbox").update({ sent_at: new Date().toISOString(), last_error: "inaktuell – inte postad" }).eq("id", row.id)
      skipped++
      continue
    }
    const message = renderOutbox(row.kind, row.payload ?? {}, crmBase)
    try {
      // Avstängda typer (t.ex. enskilda möten före v85) markeras som skickade utan att postas.
      if (message) await postToSlack(url, message)
      else skipped++
      await db.from("slack_outbox").update({ sent_at: new Date().toISOString(), attempts: row.attempts + 1, last_error: message ? null : "avstängd typ – inte postad" }).eq("id", row.id)
      if (message) sent++
    } catch (e) {
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500)
      errors.push(msg)
      await db.from("slack_outbox").update({ attempts: row.attempts + 1, last_error: msg }).eq("id", row.id)
    }
  }

  // ?test=1 (Run workflow → "Skicka ett testmeddelande"): bekräfta att boten når kanalen.
  let test: "sent" | "no_webhook" | "failed" | undefined
  let meetings: number | undefined
  if (request.nextUrl.searchParams.get("test") === "1") {
    const url = webhookUrl("meetings")
    const loaded = await loadMeetings(db, new Date(now.getTime() - 12 * 3_600_000), new Date(now.getTime() + 8 * 86_400_000))
    errors.push(...loaded.errors)
    meetings = loaded.meetings.length
    if (!url) test = "no_webhook"
    else {
      try {
        await postToSlack(url, testMessage(now, loaded.meetings, calendarIds().length, loaded.errors))
        test = "sent"
      } catch (e) {
        test = "failed"
        errors.push(e instanceof Error ? e.message : String(e))
      }
    }
  }
  if (errors.length) console.error("slack tick", errors)
  // Diagnos för inställningen (aldrig själva adresserna).
  const webhooks = { meetings: webhookProblem("meetings") ?? "ok", dev: webhookProblem("dev") ?? "ok" }
  const signing = { meetings: signingProblem("meetings") ?? "ok", dev: signingProblem("dev") ?? "ok" }
  return NextResponse.json({
    ok: errors.length === 0,
    webhooks,
    signing,
    reports,
    bookings,
    sent,
    skipped,
    waiting: waiting ?? 0,
    errors,
    ...(forced ? { report: forcedResult } : {}),
    ...(test ? { test, meetings } : {}),
    ...(bookingTest ? { booking: bookingTest } : {}),
    ...(crmBooking ? { crmBooking: crmBooking.result } : {}),
  })
}
