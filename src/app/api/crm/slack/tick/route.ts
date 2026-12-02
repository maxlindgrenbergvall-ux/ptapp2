import { connection, NextResponse, type NextRequest } from "next/server"

import { crmUrl, isCrmDeployment } from "@/lib/deployment"
import { calendarIds, fetchCalendarMeetings } from "@/lib/slack/google-calendar"
import { renderOutbox, testMessage, type Meeting } from "@/lib/slack/messages"
import { newCalendarMeetings, planMeetingPosts } from "@/lib/slack/schedule"
import { postToSlack, webhookUrl, type Bot } from "@/lib/slack/send"
import { createSupabaseAdmin, hasServiceRole } from "@/lib/supabase/admin"
import { isSupabaseEnabled } from "@/lib/supabase/config"
import { APP_URL } from "@/lib/site"
import { safeEqual } from "@/lib/slack/auth"

/**
 * GET /api/crm/slack/tick (v83) – mötesbotens hjärtslag. Schemaläggs (GitHub
 * Actions var 10:e minut, .github/workflows/slack-tick.yml) med
 *   Authorization: Bearer <CRON_SECRET>
 * Varje körning:
 *   1. läser möten: CRM:ets bokade samtal + Google Kalender (om inställt),
 *   2. lägger nya kalendermöten, dagens möten (vardagar 07:30) och
 *      påminnelser (15 min innan) i slack_outbox,
 *   3. skickar allt som väntar i kön till rätt bot och markerar det skickat.
 * Samma sak postas aldrig två gånger (dedupe_key), så rutten är säker att
 * anropa hur ofta som helst. Utan CRON_SECRET är den avstängd (404).
 */
export const maxDuration = 60

const MAX_ATTEMPTS = 5

/** Poster som inte längre är aktuella skickas inte (t.ex. när en bot slås på i efterhand). */
const STALE_MS: Record<string, number> = { meeting_reminder: 30 * 60_000, meetings_digest: 6 * 3_600_000 }
const DEFAULT_STALE_MS = 3 * 86_400_000

export async function GET(request: NextRequest) {
  // Körs alltid på begäran – aldrig förrenderad vid bygget (Cache Components).
  await connection()
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret || secret.length < 16) return NextResponse.json({ error: "Inte påslagen" }, { status: 404 })
  if (!safeEqual(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) return NextResponse.json({ error: "Obehörig" }, { status: 401 })
  if (!isSupabaseEnabled || !hasServiceRole()) return NextResponse.json({ error: "Supabase saknas" }, { status: 503 })

  const db = createSupabaseAdmin()
  const now = new Date()
  const errors: string[] = []
  const crmBase = crmUrl() ?? (isCrmDeployment() ? request.nextUrl.origin : APP_URL)

  // 1. Möten: CRM (i dag och i morgon) + Google Kalender (nästa vecka).
  const meetings: (Meeting & { created?: string | null })[] = []
  const dayStart = new Date(now.getTime() - 12 * 3_600_000)
  const { data: leads, error: leadErr } = await db
    .from("crm_leads")
    .select("id, name, gym, city, meeting_at")
    .gte("meeting_at", dayStart.toISOString())
    .lte("meeting_at", new Date(now.getTime() + 2 * 86_400_000).toISOString())
    .order("meeting_at")
    .limit(100)
  if (leadErr) errors.push(`crm: ${leadErr.message}`)
  for (const l of (leads ?? []) as { id: string; name: string; gym: string | null; city: string | null; meeting_at: string }[]) {
    const where = [l.gym, l.city].filter(Boolean).join(", ")
    meetings.push({ source: "crm", id: l.id, leadId: l.id, title: `Samtal: ${l.name}${where ? ` (${where})` : ""}`, start: l.meeting_at, end: new Date(Date.parse(l.meeting_at) + 30 * 60_000).toISOString() })
  }
  let calendarNew: ReturnType<typeof newCalendarMeetings> = []
  try {
    const cal = await fetchCalendarMeetings(dayStart, new Date(now.getTime() + 8 * 86_400_000))
    errors.push(...cal.errors.map((e) => `kalender ${e}`))
    meetings.push(...cal.meetings)
    calendarNew = newCalendarMeetings(now, cal.meetings, new Date(now.getTime() - 48 * 3_600_000))
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e))
  }

  // 2. Lägg nya poster i kön (dubbletter ignoreras av databasen).
  for (const p of [...calendarNew, ...planMeetingPosts(now, meetings)]) {
    const { error } = await db.rpc("slack_enqueue", { p_bot: p.bot, p_kind: p.kind, p_key: p.key, p_payload: p.payload })
    if (error) errors.push(`kö: ${error.message}`)
  }

  // 3. Skicka det som väntar – bara till bottar som är inställda (övriga väntar).
  const bots = (["meetings", "dev"] as const).filter((b) => webhookUrl(b))
  const { count: waiting } = await db
    .from("slack_outbox")
    .select("id", { count: "exact", head: true })
    .is("sent_at", null)
    .lt("attempts", MAX_ATTEMPTS)
    .not("bot", "in", `(${bots.join(",") || "none"})`)
  const { data: pending, error: qErr } = await db
    .from("slack_outbox")
    .select("id, bot, kind, payload, attempts, created_at")
    .is("sent_at", null)
    .in("bot", bots.length ? bots : ["none"])
    .lt("attempts", MAX_ATTEMPTS)
    .order("created_at")
    .limit(25)
  if (qErr) errors.push(`kö: ${qErr.message}`)
  let sent = 0
  let skipped = 0
  for (const row of (pending ?? []) as { id: string; bot: Bot; kind: string; payload: Record<string, unknown>; attempts: number; created_at: string }[]) {
    const url = webhookUrl(row.bot)
    if (!url) continue
    if (now.getTime() - Date.parse(row.created_at) > (STALE_MS[row.kind] ?? DEFAULT_STALE_MS)) {
      await db.from("slack_outbox").update({ sent_at: new Date().toISOString(), last_error: "inaktuell – inte postad" }).eq("id", row.id)
      skipped++
      continue
    }
    const message = renderOutbox(row.kind, row.payload ?? {}, crmBase)
    try {
      if (message) await postToSlack(url, message)
      await db.from("slack_outbox").update({ sent_at: new Date().toISOString(), attempts: row.attempts + 1, last_error: null }).eq("id", row.id)
      sent++
    } catch (e) {
      const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500)
      errors.push(msg)
      await db.from("slack_outbox").update({ attempts: row.attempts + 1, last_error: msg }).eq("id", row.id)
    }
  }
  // ?test=1 (Run workflow → "Skicka ett testmeddelande"): bekräfta att boten når kanalen.
  let test: "sent" | "no_webhook" | "failed" | undefined
  if (request.nextUrl.searchParams.get("test") === "1") {
    const url = webhookUrl("meetings")
    if (!url) test = "no_webhook"
    else {
      try {
        await postToSlack(url, testMessage(now, meetings, calendarIds().length, errors))
        test = "sent"
      } catch (e) {
        test = "failed"
        errors.push(e instanceof Error ? e.message : String(e))
      }
    }
  }
  if (errors.length) console.error("slack tick", errors)
  return NextResponse.json({ ok: errors.length === 0, meetings: meetings.length, sent, skipped, waiting: waiting ?? 0, errors, ...(test ? { test } : {}) })
}
