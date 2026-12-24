import { NextResponse, type NextRequest } from "next/server"

import { referrerHost } from "@/lib/analytics/tracking"
import { clientIp, rateLimited, tooManyRequests } from "@/lib/rate-limit"
import { waitlistBody } from "@/lib/waitlist/schema"
import { joinWaitlist } from "@/lib/waitlist/store"

/**
 * POST /api/waitlist (v100) – väntelistan på coavira.fit/vantelista.
 * Svaret är detsamma oavsett om adressen redan stod på listan, så att ingen kan
 * pröva sig fram till vilka som skrivit upp sig. Inget mejl skickas härifrån.
 */
export async function POST(request: NextRequest) {
  const text = await request.text().catch(() => "")
  if (text.length > 4000) return NextResponse.json({ error: "För mycket data" }, { status: 413 })
  let json: unknown = null
  try {
    json = JSON.parse(text)
  } catch {}
  const parsed = waitlistBody.safeParse(json)
  if (!parsed.success) {
    const email = parsed.error.issues.find((i) => i.path[0] === "email")
    return NextResponse.json({ error: email ? "Skriv en giltig e-postadress" : "Ogiltig förfrågan" }, { status: 400 })
  }
  const b = parsed.data
  if (b.website) return NextResponse.json({ ok: true }) // robot
  // Generöst: många kan dela IP hos en mobiloperatör.
  if (await rateLimited(`waitlist:${clientIp(request)}`, 20, 600)) return tooManyRequests(600)
  try {
    await joinWaitlist({
      email: b.email,
      utm_source: b.utm_source || null,
      utm_medium: b.utm_medium || null,
      utm_campaign: b.utm_campaign || null,
      referrer: referrerHost(b.referrer, request.headers.get("host")),
    })
  } catch (e) {
    console.error("waitlist", e instanceof Error ? e.message : String(e))
    return NextResponse.json({ error: "Det gick inte att spara just nu. Försök igen om en stund." }, { status: 503 })
  }
  return NextResponse.json({ ok: true })
}
