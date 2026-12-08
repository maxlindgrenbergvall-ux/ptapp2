import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { fetchCalendarMeetings } from "@/lib/slack/google-calendar"
import { mergeMeetings } from "@/lib/slack/merge"
import type { Meeting } from "@/lib/slack/messages"
import { patchNotes, type DevlogEvent, type PipelineSummary } from "@/lib/slack/reports"
import type { SlackMessage } from "@/lib/slack/messages"

/**
 * Slackbottarnas data (v85), läses med service role:
 *   loadMeetings    – CRM-samtal (slack_crm_meetings) + Google Kalender, samma möte en gång (v86)
 *   loadCrmMeetings – bara CRM-samtalen
 *   loadPipeline    – slack_pipeline_summary
 *   claimDevlog     – tar Dev Helpers oskickade händelser ur kön (markerar dem skickade)
 *   releaseDevlog   – lägger tillbaka dem om utskicket misslyckades
 */
type CrmMeetingRow = {
  id: string
  name: string
  gym: string | null
  city: string | null
  meeting_at: string
  owner_email: string | null
  owner_name: string | null
  no_show: boolean
}

export async function loadCrmMeetings(db: SupabaseClient, from: Date, to: Date): Promise<{ meetings: Meeting[]; error: string | null }> {
  const { data, error } = await db.rpc("slack_crm_meetings", { p_from: from.toISOString(), p_to: to.toISOString() })
  const meetings: Meeting[] = []
  for (const l of (Array.isArray(data) ? data : []) as CrmMeetingRow[]) {
    const where = [l.gym, l.city].filter(Boolean).join(", ")
    meetings.push({
      source: "crm",
      id: l.id,
      leadId: l.id,
      leadName: l.name,
      title: `Samtal: ${l.name}${where ? ` (${where})` : ""}`,
      start: l.meeting_at,
      end: new Date(Date.parse(l.meeting_at) + 30 * 60_000).toISOString(),
      owners: l.owner_email ? [l.owner_email.toLowerCase()] : [],
      noShow: Boolean(l.no_show),
    })
  }
  return { meetings, error: error ? `crm: ${error.message}` : null }
}

export async function loadMeetings(db: SupabaseClient, from: Date, to: Date): Promise<{ meetings: Meeting[]; errors: string[] }> {
  const errors: string[] = []
  const crm = await loadCrmMeetings(db, from, to)
  if (crm.error) errors.push(crm.error)
  let cal: Meeting[] = []
  try {
    const r = await fetchCalendarMeetings(from, to)
    errors.push(...r.errors.map((e) => `kalender ${e}`))
    cal = r.meetings
  } catch (e) {
    errors.push(`kalender: ${e instanceof Error ? e.message : String(e)}`)
  }
  // v86: ett möte som finns både i CRM:et och i kalendern visas en gång – som CRM-samtalet.
  return { meetings: mergeMeetings(crm.meetings, cal), errors }
}

export async function loadPipeline(db: SupabaseClient, from: Date, to: Date): Promise<{ pipeline: PipelineSummary | null; error: string | null }> {
  const { data, error } = await db.rpc("slack_pipeline_summary", { p_from: from.toISOString(), p_to: to.toISOString() })
  if (error || !data || typeof data !== "object") return { pipeline: null, error: error?.message ?? "tomt svar" }
  return { pipeline: data as PipelineSummary, error: null }
}

type DevlogRow = { id: string; payload: Omit<DevlogEvent, "at">; created_at: string }

/** Antal händelser som väntar på nästa Patch Notes. */
export async function pendingDevlog(db: SupabaseClient): Promise<{ events: DevlogEvent[]; ids: string[]; error: string | null }> {
  const { data, error } = await db
    .from("slack_outbox")
    .select("id, payload, created_at")
    .eq("kind", "devlog")
    .is("sent_at", null)
    .order("created_at")
    .limit(200)
  if (error) return { events: [], ids: [], error: error.message }
  const rows = (data ?? []) as DevlogRow[]
  return { events: rows.map((r) => ({ ...r.payload, at: r.created_at })), ids: rows.map((r) => r.id), error: null }
}

/**
 * Tar alla oskickade händelser och bygger Patch Notes. Raderna markeras som
 * skickade i samma UPDATE (sent_at is null), så två samtidiga utskick aldrig
 * får med samma händelse. Misslyckas utskicket: releaseDevlog(ids).
 */
export async function claimDevlog(db: SupabaseClient, now: Date): Promise<{ message: SlackMessage | null; ids: string[]; error: string | null }> {
  const pending = await pendingDevlog(db)
  if (pending.error) return { message: null, ids: [], error: pending.error }
  if (!pending.ids.length) return { message: null, ids: [], error: null }
  const { data, error } = await db
    .from("slack_outbox")
    .update({ sent_at: now.toISOString(), last_error: null })
    .in("id", pending.ids)
    .is("sent_at", null)
    .select("id, payload, created_at")
  if (error) return { message: null, ids: [], error: error.message }
  const rows = (data ?? []) as DevlogRow[]
  const events = rows.map((r) => ({ ...r.payload, at: r.created_at }))
  return { message: patchNotes(events, now), ids: rows.map((r) => r.id), error: null }
}

export async function releaseDevlog(db: SupabaseClient, ids: string[], reason: string): Promise<void> {
  if (!ids.length) return
  await db.from("slack_outbox").update({ sent_at: null, last_error: reason.slice(0, 500) }).in("id", ids)
}

/** Lägger en händelse i Dev Helpers kö. Samma händelse två gånger (samma nyckel) räknas en gång. */
export async function enqueueDevlog(db: SupabaseClient, event: Omit<DevlogEvent, "at">, key: string): Promise<string | null> {
  const { error } = await db.rpc("slack_enqueue", { p_bot: "dev", p_kind: "devlog", p_key: `devlog:${key}`, p_payload: event })
  return error?.message ?? null
}
