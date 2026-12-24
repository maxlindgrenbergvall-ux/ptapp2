import "server-only"

import { crmDemoEnabled } from "@/lib/crm/auth"
import { createSupabaseAdmin, hasServiceRole } from "@/lib/supabase/admin"
import { isSupabaseEnabled } from "@/lib/supabase/config"
import { createSupabaseServerClient } from "@/lib/supabase/server"
import { WAITLIST_PATH, type WaitlistRow } from "@/lib/waitlist/schema"

/**
 * Väntelistans lager (v100). Produktion: tabellen waitlist – servern skriver med
 * service role, admin läser och raderar med sin egen session (RLS, is_admin()).
 * Demoläge med CRM_DEMO=1: i serverns minne, så att flödet går att testa.
 */
type NewRow = Omit<WaitlistRow, "id" | "created_at" | "claimed_at">

const memory = globalThis as typeof globalThis & { __coaviraWaitlist?: WaitlistRow[] }

/** Sparar adressen. Står den redan på listan händer inget. Kastar om den inte kunde sparas. */
export async function joinWaitlist(row: NewRow): Promise<void> {
  if (!isSupabaseEnabled) {
    if (!crmDemoEnabled()) throw new Error("demoläge utan lagring")
    const list = (memory.__coaviraWaitlist ??= [])
    if (!list.some((r) => r.email === row.email)) list.unshift({ ...row, id: crypto.randomUUID(), created_at: new Date().toISOString(), claimed_at: null })
    return
  }
  if (!hasServiceRole()) throw new Error("SUPABASE_SERVICE_ROLE_KEY saknas")
  const { error } = await createSupabaseAdmin().from("waitlist").upsert(row, { onConflict: "email", ignoreDuplicates: true })
  if (error) throw new Error(error.message)
}

const PAGE = 1000

/** Hela listan, nyast först. Anroparen har kontrollerat att det är en administratör. */
export async function listWaitlist(): Promise<WaitlistRow[]> {
  if (!isSupabaseEnabled) return memory.__coaviraWaitlist ?? []
  const supabase = await createSupabaseServerClient()
  const rows: WaitlistRow[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from("waitlist")
      .select("id, email, utm_source, utm_medium, utm_campaign, referrer, created_at, claimed_at")
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, from + PAGE - 1)
    if (error) throw new Error(error.message)
    rows.push(...((data ?? []) as WaitlistRow[]))
    if (!data || data.length < PAGE) return rows
  }
}

/** Antal visningar av kampanjsidan (cookie-fri statistik, v82). null = går inte att läsa. */
export async function countWaitlistViews(): Promise<number | null> {
  if (!isSupabaseEnabled) return null
  const { count, error } = await (await createSupabaseServerClient())
    .from("landing_page_views")
    .select("id", { count: "exact", head: true })
    .eq("event", "pageview")
    .eq("path", WAITLIST_PATH)
  return error ? null : count
}

export async function removeFromWaitlist(id: string): Promise<void> {
  if (!isSupabaseEnabled) {
    memory.__coaviraWaitlist = (memory.__coaviraWaitlist ?? []).filter((r) => r.id !== id)
    return
  }
  const { error } = await (await createSupabaseServerClient()).from("waitlist").delete().eq("id", id)
  if (error) throw new Error(error.message)
}
