/**
 * Mötesboten (v83): vad ska postas vid varje körning? Rena funktioner.
 *
 *   - Dagens möten: en gång per vardag, vid första körningen efter 07:30 svensk tid.
 *   - Påminnelse: när ett möte börjar inom 15 minuter (en gång per möte och tid).
 *   - Nytt möte i Google Kalender: skapat de senaste 48 timmarna och inte passerat.
 *     (CRM-samtalen annonseras av databasen när de bokas.)
 * dedupe_key gör att samma sak aldrig postas två gånger, hur ofta körningen än går.
 */
import type { Meeting } from "@/lib/slack/messages"

export const REMINDER_MINUTES = 15
export const DIGEST_AT = { hour: 7, minute: 30 }

const TZ = "Europe/Stockholm"

/** Svensk kalenderdag (YYYY-MM-DD), veckodag (0 = sön) och klockslag. */
export function stockholmParts(d: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, weekday: "short" })
      .formatToParts(d)
      .map((p) => [p.type, p.value])
  )
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday)
  return { date: `${parts.year}-${parts.month}-${parts.day}`, weekday, hour: Number(parts.hour) % 24, minute: Number(parts.minute) }
}

export type Enqueue = { bot: "meetings"; kind: string; key: string; payload: Record<string, unknown> }

export function planMeetingPosts(now: Date, meetings: Meeting[]): Enqueue[] {
  const out: Enqueue[] = []
  const t = stockholmParts(now)
  const nowMs = now.getTime()
  const sorted = [...meetings].sort((a, b) => Date.parse(a.start) - Date.parse(b.start))

  // Dagens möten (vardagar).
  const afterDigest = t.hour > DIGEST_AT.hour || (t.hour === DIGEST_AT.hour && t.minute >= DIGEST_AT.minute)
  // Före lunch – en försenad körning postar inte "dagens möten" på eftermiddagen.
  if (t.weekday >= 1 && t.weekday <= 5 && afterDigest && t.hour < 12) {
    const today = sorted.filter((m) => stockholmParts(new Date(m.start)).date === t.date)
    const tomorrowDate = stockholmParts(new Date(nowMs + 86_400_000)).date
    out.push({
      bot: "meetings",
      kind: "meetings_digest",
      key: `digest:${t.date}`,
      payload: { date: now.toISOString(), meetings: today, tomorrow: sorted.filter((m) => stockholmParts(new Date(m.start)).date === tomorrowDate).length },
    })
  }

  for (const m of sorted) {
    const start = Date.parse(m.start)
    if (!Number.isFinite(start) || m.allDay) continue
    const until = start - nowMs
    if (until > 0 && until <= REMINDER_MINUTES * 60_000) {
      out.push({ bot: "meetings", kind: "meeting_reminder", key: `remind:${m.source}:${m.id}:${start}`, payload: { ...m, now: now.toISOString() } })
    }
  }
  return out
}

/** Kalendermöten som är nya (skapade efter newSince) och inte har passerat. */
export function newCalendarMeetings(now: Date, meetings: (Meeting & { created?: string | null })[], newSince: Date): Enqueue[] {
  return meetings
    .filter((m) => m.source === "gcal" && m.created && Date.parse(m.created) >= newSince.getTime() && Date.parse(m.start) > now.getTime())
    .map((m) => ({
      bot: "meetings" as const,
      kind: "meeting_booked",
      key: `gcal:${m.id}:${Date.parse(m.start)}`,
      payload: { ...m, source: "gcal" },
    }))
}
