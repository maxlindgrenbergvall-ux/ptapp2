/**
 * v95: hämta och tolka en iCal-kalender på servern (se external.ts för
 * adresskontrollen). Bara för servern – ical.js ska inte in i webbläsarens paket.
 */
import "server-only"
import ICAL from "ical.js"

import { normalizeCalendarUrl, type BusyEvent } from "@/lib/calendar/external"


const MAX_BYTES = 3_000_000
const MAX_EVENTS = 500
/** Högst så många förekomster per återkommande händelse (skydd mot oändliga serier). */
const MAX_OCCURRENCES = 2000

/** Händelserna i [from, to) – återkommande serier räknas ut, inställda hoppas över. */
export function parseIcs(text: string, from: Date, to: Date): BusyEvent[] {
  const root = new ICAL.Component(ICAL.parse(text))
  // Kalenderns egna tidszoner (Outlook använder t.ex. "W. Europe Standard Time").
  for (const tz of root.getAllSubcomponents("vtimezone")) {
    try {
      const zone = new ICAL.Timezone(tz)
      if (zone.tzid && !ICAL.TimezoneService.has(zone.tzid)) ICAL.TimezoneService.register(zone)
    } catch {}
  }
  const vevents = root.getAllSubcomponents("vevent")
  // Ändrade förekomster (RECURRENCE-ID) kopplas till sin serie.
  const masters = new Map<string, ICAL.Event>()
  const exceptions: ICAL.Event[] = []
  for (const c of vevents) {
    const e = new ICAL.Event(c)
    if (c.hasProperty("recurrence-id")) exceptions.push(e)
    else masters.set(e.uid, e)
  }
  for (const ex of exceptions) masters.get(ex.uid)?.relateException(ex)

  const out: BusyEvent[] = []
  const fromMs = from.getTime()
  const toMs = to.getTime()
  const push = (start: ICAL.Time, end: ICAL.Time, ev: ICAL.Event) => {
    // Heldagar saknar tidszon: lagra datumet som UTC-midnatt så att klienten kan läsa det som ett rent datum.
    const ms = (t: ICAL.Time) => (t.isDate ? Date.UTC(t.year, t.month - 1, t.day) : t.toJSDate().getTime())
    const s = ms(start)
    const e = Math.max(ms(end), s)
    if (e <= fromMs || s >= toMs) return
    out.push({ start: new Date(s).toISOString(), end: new Date(e).toISOString(), allDay: start.isDate, title: (ev.summary ?? "").slice(0, 120) })
  }
  const cancelled = (ev: ICAL.Event) => String(ev.component.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED"

  for (const ev of masters.values()) {
    if (out.length >= MAX_EVENTS) break
    if (!ev.startDate) continue
    if (!ev.isRecurring()) {
      if (!cancelled(ev)) push(ev.startDate, ev.endDate ?? ev.startDate, ev)
      continue
    }
    const it = ev.iterator()
    let next: ICAL.Time | null
    let n = 0
    while ((next = it.next()) && n++ < MAX_OCCURRENCES && out.length < MAX_EVENTS) {
      if (next.toJSDate().getTime() >= toMs) break
      const occ = ev.getOccurrenceDetails(next)
      if (cancelled(occ.item)) continue
      push(occ.startDate, occ.endDate, occ.item)
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start)).slice(0, MAX_EVENTS)
}

/** Hämta .ics-filen säkert (se överst). Kastar Error med ett begripligt meddelande. */
export async function fetchCalendar(url: string, fetchImpl: typeof fetch = fetch): Promise<string> {
  let current = url
  for (let hop = 0; hop <= 3; hop++) {
    const check = normalizeCalendarUrl(current)
    if (!check.ok) throw new Error(check.error)
    const res = await fetchImpl(check.url, {
      redirect: "manual",
      headers: { Accept: "text/calendar, text/plain;q=0.8, */*;q=0.1", "User-Agent": "Coavira-calendar/1.0" },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    })
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location")
      if (!loc) throw new Error("Kalendern kunde inte hämtas")
      current = new URL(loc, check.url).toString()
      continue
    }
    if (res.status === 404 || res.status === 401 || res.status === 403) throw new Error("Kalendern hittades inte – kontrollera att länken är hemlig/publicerad och kopierad helt")
    if (!res.ok || !res.body) throw new Error("Kalendern kunde inte hämtas just nu")
    const len = Number(res.headers.get("content-length") ?? 0)
    if (len > MAX_BYTES) throw new Error("Kalendern är för stor")
    const reader = res.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MAX_BYTES) {
        await reader.cancel().catch(() => {})
        throw new Error("Kalendern är för stor")
      }
      chunks.push(value)
    }
    const text = new TextDecoder().decode(Buffer.concat(chunks))
    if (!/^\s*BEGIN:VCALENDAR/i.test(text)) throw new Error("Länken är inte en iCal-kalender (.ics)")
    return text
  }
  throw new Error("För många omdirigeringar")
}
