import { NextResponse, type NextRequest } from "next/server"

import { errorBody, errorStoreEnabled, saveError, toRow } from "@/lib/errors/store"
import { isBot } from "@/lib/analytics/tracking"
import { clientIp, rateLimited } from "@/lib/rate-limit"

/**
 * Felrapporter från appen (v96). Anonymt och tvättat (se src/lib/errors/scrub.ts).
 * Svarar alltid 204 – en trasig rapport ska aldrig ge fler fel hos användaren.
 * Högst 30 rapporter per IP och tio minuter (IP:n sparas inte).
 */
export async function POST(request: NextRequest) {
  const done = new NextResponse(null, { status: 204 })
  if (!errorStoreEnabled()) return done
  const ua = request.headers.get("user-agent") ?? ""
  if (isBot(ua)) return done
  const text = await request.text().catch(() => "")
  if (!text || text.length > 4000) return done
  let json: unknown = null
  try {
    json = JSON.parse(text)
  } catch {
    return done
  }
  const parsed = errorBody.safeParse(json)
  if (!parsed.success) return done
  if (await rateLimited(`client-error:${clientIp(request)}`, 30, 600)) return done
  await saveError(await toRow(parsed.data, ua))
  return done
}
