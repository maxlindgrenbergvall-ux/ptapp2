import "server-only"

import { z } from "zod"

import { crmDemoEnabled } from "@/lib/crm/auth"
import { browserFamily, scrubMessage, scrubPath } from "@/lib/errors/scrub"
import { createSupabaseAdmin, hasServiceRole } from "@/lib/supabase/admin"
import { isSupabaseEnabled } from "@/lib/supabase/config"

/**
 * Felrapporter (v96): tas emot av /api/track/error och visas i /admin/fel.
 * Produktion: tabellen client_errors (service role skriver, admin läser).
 * Demoläge med CRM_DEMO=1: i serverns minne, så att flödet går att testa.
 */

export const errorBody = z
  .object({
    kind: z.enum(["render", "error", "rejection"]),
    message: z.string().min(1).max(2000),
    digest: z.string().max(40).optional(),
    path: z.string().max(2000),
    platform: z.enum(["web", "ios", "android"]),
  })
  .strict()

export type ErrorRow = {
  fingerprint: string
  kind: "render" | "error" | "rejection"
  message: string
  digest: string | null
  path: string
  release: string | null
  platform: "web" | "ios" | "android"
  browser: string | null
  created_at: string
}

export type ErrorGroup = {
  fingerprint: string
  kind: ErrorRow["kind"]
  message: string
  path: string
  count: number
  firstAt: string
  lastAt: string
  platforms: string[]
  browsers: string[]
  releases: string[]
  digest: string | null
}

const RETENTION_DAYS = 30

async function sha256(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

/** Gör en tvättad rad av det klienten skickade (servern tvättar alltid igen). */
export async function toRow(body: z.infer<typeof errorBody>, ua: string): Promise<ErrorRow> {
  const message = scrubMessage(body.message)
  const path = scrubPath(body.path)
  // Samma fel = samma typ, samma meddelande (utan siffror) och samma sidmall.
  const fingerprint = (await sha256(`${body.kind}|${message.replace(/\d+/g, "#")}|${path}`)).slice(0, 32)
  const release = (process.env.VERCEL_GIT_COMMIT_SHA ?? "").slice(0, 7).toLowerCase() || null
  return {
    fingerprint,
    kind: body.kind,
    message,
    digest: body.digest && /^[\w-]{1,40}$/.test(body.digest) ? body.digest : null,
    path,
    release: release && /^[0-9a-z]+$/.test(release) ? release : null,
    platform: body.platform,
    browser: browserFamily(ua),
    created_at: new Date().toISOString(),
  }
}

const demo = globalThis as typeof globalThis & { __coaviraErrors?: ErrorRow[] }

export const errorStoreEnabled = () => (isSupabaseEnabled ? hasServiceRole() : crmDemoEnabled())

export async function saveError(row: ErrorRow): Promise<void> {
  if (!isSupabaseEnabled) {
    if (!crmDemoEnabled()) return
    const list = (demo.__coaviraErrors ??= [])
    list.unshift(row)
    list.length = Math.min(list.length, 500)
    return
  }
  if (!hasServiceRole()) return
  const admin = createSupabaseAdmin()
  const { error } = await admin.from("client_errors").insert(row)
  if (error) console.error("client_errors insert", error.message)
  // Städa ibland (ungefär var 50:e rapport) i stället för ett schemalagt jobb.
  if (Math.random() < 0.02) {
    const cutoff = new Date(Date.now() - RETENTION_DAYS * 86_400_000).toISOString()
    await admin.from("client_errors").delete().lt("created_at", cutoff)
  }
}

/** Grupperar raderna per fel, mest förekommande först. */
export function groupErrors(rows: ErrorRow[]): ErrorGroup[] {
  const map = new Map<string, ErrorGroup & { _p: Set<string>; _b: Set<string>; _r: Set<string> }>()
  for (const r of rows) {
    let g = map.get(r.fingerprint)
    if (!g) {
      g = { fingerprint: r.fingerprint, kind: r.kind, message: r.message, path: r.path, count: 0, firstAt: r.created_at, lastAt: r.created_at, platforms: [], browsers: [], releases: [], digest: r.digest, _p: new Set(), _b: new Set(), _r: new Set() }
      map.set(r.fingerprint, g)
    }
    g.count++
    if (r.created_at < g.firstAt) g.firstAt = r.created_at
    if (r.created_at > g.lastAt) {
      g.lastAt = r.created_at
      g.digest = r.digest ?? g.digest
    }
    g._p.add(r.platform)
    if (r.browser) g._b.add(r.browser)
    if (r.release) g._r.add(r.release)
  }
  return [...map.values()]
    .map(({ _p, _b, _r, ...g }) => ({ ...g, platforms: [..._p], browsers: [..._b], releases: [..._r] }))
    .sort((a, b) => b.count - a.count || b.lastAt.localeCompare(a.lastAt))
}

/** De senaste dagarnas rader (för admin). `read` är admins egen Supabase-klient (RLS). */
export async function recentErrors(days: number, read?: { from: ReturnType<typeof createSupabaseAdmin>["from"] }): Promise<ErrorRow[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString()
  if (!isSupabaseEnabled) return (demo.__coaviraErrors ?? []).filter((r) => r.created_at >= since)
  if (!read) return []
  const { data, error } = await read
    .from("client_errors")
    .select("fingerprint, kind, message, digest, path, release, platform, browser, created_at")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(5000)
  if (error) throw new Error(error.message)
  return (data ?? []) as ErrorRow[]
}
