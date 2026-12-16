import { createHash } from "node:crypto"
import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { normalizeCalendarUrl } from "@/lib/calendar/external"
import { fetchCalendar, parseIcs } from "@/lib/calendar/external-ics"
import { clientIp, rateLimited, tooManyRequests } from "@/lib/rate-limit"
import { isSupabaseEnabled } from "@/lib/supabase/config"
import { createSupabaseServerClient } from "@/lib/supabase/server"

/**
 * v95: din vanliga kalender i appen.
 *   POST /api/calendar/external { from, to, url? } → { connected, provider, events }
 *
 * Med Supabase: användaren identifieras med sessionen och adressen läses från
 * external_calendars (bara ägaren kan läsa den). `url` skickas bara när en ny
 * adress provas innan den sparas. I demoläget (utan Supabase) skickas adressen
 * från webbläsaren varje gång. Svaret innehåller bara tid, heldag och rubrik –
 * aldrig adressen. Se src/lib/calendar/external.ts för hämtningens skydd.
 */
const body = z
  .object({
    from: z.iso.datetime({ offset: true }),
    to: z.iso.datetime({ offset: true }),
    url: z.string().max(1000).optional(),
  })
  .strict()

const CACHE_MS = 5 * 60_000
const cache = new Map<string, { at: number; text: string }>()

async function cachedCalendar(url: string) {
  const key = createHash("sha256").update(url).digest("hex")
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.text
  const text = await fetchCalendar(url)
  if (cache.size > 100) cache.delete(cache.keys().next().value!)
  cache.set(key, { at: Date.now(), text })
  return text
}

export async function POST(request: NextRequest) {
  const parsed = body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Ogiltig förfrågan" }, { status: 400 })
  const from = new Date(parsed.data.from)
  const to = new Date(parsed.data.to)
  if (!(to > from) || to.getTime() - from.getTime() > 70 * 86_400_000) return NextResponse.json({ error: "Ogiltigt datumintervall" }, { status: 400 })

  let raw = parsed.data.url
  let who = `ip:${clientIp(request)}`
  if (isSupabaseEnabled) {
    const supabase = await createSupabaseServerClient()
    const { data: auth } = await supabase.auth.getUser()
    if (!auth.user) return NextResponse.json({ error: "Logga in igen" }, { status: 401 })
    who = `user:${auth.user.id}`
    if (!raw) {
      const { data } = await supabase.from("external_calendars").select("url").eq("user_id", auth.user.id).maybeSingle()
      raw = data?.url
    }
  }
  if (!raw) return NextResponse.json({ connected: false, events: [] })
  if (await rateLimited(`ext-cal:${who}`, 60, 3600)) return tooManyRequests(3600)

  const norm = normalizeCalendarUrl(raw)
  if (!norm.ok) return NextResponse.json({ error: norm.error }, { status: 422 })
  try {
    const events = parseIcs(await cachedCalendar(norm.url), from, to)
    return NextResponse.json({ connected: true, provider: norm.provider, events }, { headers: { "Cache-Control": "private, no-store" } })
  } catch (e) {
    const message = e instanceof Error && /[åäö]|Kalendern|Länken|Adressen|Bara/.test(e.message) ? e.message : "Kalendern kunde inte läsas"
    return NextResponse.json({ error: message }, { status: 422 })
  }
}
