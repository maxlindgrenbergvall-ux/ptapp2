"use client"

/**
 * Telefonens kalender i Mina pass (v95). Ett tryck på "Visa min kalender" ger
 * systemets egen tillåt-ruta, och sedan läser appen mötena direkt ur
 * telefonen: iCloud, Google, Outlook och allt annat som redan finns i
 * Kalender-appen. Ingen inloggning och inga länkar.
 *
 * Bara läsning. Mötena stannar på telefonen: de skickas aldrig till servern
 * och PT:n ser dem aldrig. På webben och i äldre appbyggen (utan pluginet)
 * är allt här avstängt.
 */
import { Capacitor } from "@capacitor/core"

import { isNativeApp } from "@/lib/native/app"

/** Ett möte ur telefonens kalender, tider i millisekunder. */
export type BusyEvent = { start: number; end: number; allDay: boolean; title: string }

const ON_KEY = "coavira:devicecal:on"
export const DEVICE_CALENDAR_CHANGED = "coavira:devicecal"
const MAX_EVENTS = 500

// Pluginet lindas in i ett objekt: ett Capacitor-plugin får inte returneras direkt ur ett promise.
const plugin = async () => ({ Cal: (await import("@ebarooni/capacitor-calendar")).CapacitorCalendar })

/** Kan appen läsa telefonens kalender (native-app med pluginet i bygget)? */
export function deviceCalendarAvailable(): boolean {
  return isNativeApp() && Capacitor.isPluginAvailable("CapacitorCalendar")
}

export function deviceCalendarOn(): boolean {
  try {
    return deviceCalendarAvailable() && localStorage.getItem(ON_KEY) === "1"
  } catch {
    return false
  }
}

function setOn(on: boolean) {
  try {
    if (on) localStorage.setItem(ON_KEY, "1")
    else localStorage.removeItem(ON_KEY)
  } catch {
    // ignoreras
  }
  window.dispatchEvent(new Event(DEVICE_CALENDAR_CHANGED))
}

/** Be om läsbehörighet (systemets dialog). false = nekad. */
export async function turnOnDeviceCalendar(): Promise<boolean> {
  const { Cal } = await plugin()
  const { result } = await Cal.requestReadOnlyCalendarAccess()
  const ok = result === "granted"
  setOn(ok)
  return ok
}

export function turnOffDeviceCalendar() {
  setOn(false)
}

/** Mötena som överlappar [from, to). */
export async function listDeviceEvents(from: Date, to: Date): Promise<BusyEvent[]> {
  const { Cal } = await plugin()
  const { result } = await Cal.listEventsInRange({ from: from.getTime(), to: to.getTime() })
  return result
    .filter((e) => e.status !== "canceled")
    .slice(0, MAX_EVENTS)
    .map((e) => ({ start: e.startDate, end: Math.max(e.endDate, e.startDate), allDay: Boolean(e.isAllDay), title: (e.title ?? "").slice(0, 120) }))
    .sort((a, b) => a.start - b.start)
}

/**
 * Heldagar: iOS ger lokal midnatt, Android UTC-midnatt. UTC-midnatt läses som
 * ett rent datum, annat som lokal tid – så hamnar heldagen på rätt dag.
 */
function dayOf(ms: number): Date {
  const d = new Date(ms)
  if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0) return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

/** Mötets tider i lokal tid. */
export function busyRange(ev: BusyEvent): { start: Date; end: Date } {
  if (!ev.allDay) return { start: new Date(ev.start), end: new Date(ev.end) }
  const start = dayOf(ev.start)
  const end = dayOf(ev.end)
  return { start, end: end > start ? end : new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1) }
}

/** Ligger mötet (helt eller delvis) på dagen d? */
export function busyOnDay(ev: BusyEvent, d: Date): boolean {
  const { start, end } = busyRange(ev)
  const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const dayEnd = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)
  return start < dayEnd && (end > dayStart || (end.getTime() === start.getTime() && start >= dayStart))
}
