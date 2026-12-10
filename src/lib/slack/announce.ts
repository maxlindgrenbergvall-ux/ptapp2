import type { SupabaseClient } from "@supabase/supabase-js"

import { loadCrmMeetings } from "@/lib/slack/data"
import { calendarIds, fetchCalendarMeetings } from "@/lib/slack/google-calendar"
import { bookingMessage, calendarBookingKey, crmBookingKey, MATCH_MINUTES, sameMeeting } from "@/lib/slack/merge"
import type { Meeting } from "@/lib/slack/messages"
import { meetingPeople, ownerNames } from "@/lib/slack/people"
import { postToSlack, webhookUrl } from "@/lib/slack/send"

/**
 * v92: notis i #möten direkt när ett samtal bokas i CRM:et ("Boka samtal" eller ny
 * mötestid). Väntar inte på mötesbotens schemalagda körning – GitHub kör den bara
 * några gånger per dygn. Samma möte ger en notis: nyckeln är densamma som när
 * kalendern hittar mötet, och ett möte som redan annonserats från kalendern hoppas över.
 * Misslyckas utskicket ligger notisen kvar i kön och mötesboten försöker igen.
 */
export type AnnounceResult = "sent" | "queued" | "already" | "none" | "off"

const AHEAD_MS = 180 * 86_400_000

export const calendarPingsOff = () => process.env.SLACK_CALENDAR_PINGS?.trim().toLowerCase() === "off"

export async function announceCrmBooking(db: SupabaseClient, leadId: string, opts: { now?: Date; crmBase: string | null }): Promise<{ result: AnnounceResult; error?: string }> {
  const url = webhookUrl("meetings")
  if (!url || calendarPingsOff()) return { result: "off" }
  const now = opts.now ?? new Date()
  const crm = await loadCrmMeetings(db, now, new Date(now.getTime() + AHEAD_MS))
  if (crm.error) return { result: "none", error: crm.error }
  const lead = crm.meetings.find((m) => m.leadId === leadId)
  if (!lead) return { result: "none" } // ingen kommande tid (t.ex. borttagen eller passerad)

  // Ligger mötet redan i kalendern? Då används kalenderns videolänk, och har kalendern
  // redan gett en notis för det blir det ingen ny.
  let cal: Meeting | undefined
  if (calendarIds().length) {
    try {
      const start = Date.parse(lead.start)
      const r = await fetchCalendarMeetings(new Date(start - MATCH_MINUTES * 60_000), new Date(start + MATCH_MINUTES * 60_000 + 1))
      cal = r.meetings.find((m) => sameMeeting(lead, m))
    } catch {
      // Kalendern är ett tillägg – notisen skickas ändå.
    }
  }
  const key = crmBookingKey(lead)
  const keys = cal ? [key, calendarBookingKey(cal)] : [key]
  const { data: existing } = await db.from("slack_outbox").select("dedupe_key").in("dedupe_key", keys)
  if ((existing ?? []).length) return { result: "already" }

  const meeting: Meeting = cal ? { ...cal, start: lead.start, end: lead.end } : lead
  const message = bookingMessage({ meeting, lead, who: ownerNames(lead.owners, meetingPeople()), crmBase: opts.crmBase, viaCrm: !cal })
  const { error: qErr } = await db.rpc("slack_enqueue", { p_bot: "meetings", p_kind: "calendar_booked", p_key: key, p_payload: message })
  if (qErr) return { result: "none", error: `kö: ${qErr.message}` }

  // Ta posten (så att en samtidig körning av mötesboten inte skickar den också) och skicka.
  const { data: claimed } = await db.from("slack_outbox").update({ sent_at: new Date().toISOString(), attempts: 1 }).eq("dedupe_key", key).is("sent_at", null).select("id")
  if (!(claimed ?? []).length) return { result: "already" }
  try {
    await postToSlack(url, message)
    return { result: "sent" }
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500)
    await db.from("slack_outbox").update({ sent_at: null, last_error: msg }).eq("dedupe_key", key)
    return { result: "queued", error: msg }
  }
}
