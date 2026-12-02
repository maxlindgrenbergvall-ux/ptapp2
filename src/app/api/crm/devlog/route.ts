import { createHash } from "node:crypto"

import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { safeEqual } from "@/lib/slack/auth"
import { enqueueDevlog } from "@/lib/slack/data"
import { createSupabaseAdmin, hasServiceRole } from "@/lib/supabase/admin"
import { isSupabaseEnabled } from "@/lib/supabase/config"

/**
 * POST /api/crm/devlog (v85) – Dev Helpers mellanlagring. GitHub Actions
 * (scripts/devhelper/patch-notes.mjs) skickar nya versioner, ändringar och
 * fixar hit i stället för till Slack:
 *   Authorization: Bearer <SECURITY_REPORT_SECRET>
 * Händelsen sparas i slack_outbox (kind = 'devlog') och kommer med i nästa
 * samlade "Patch Notes" (schema eller /patchnotes). Säkerhetskontrollerna
 * hamnar i samma kö via /api/crm/security-report.
 * Samma händelse två gånger (t.ex. en omkörd workflow) sparas en gång.
 */
const httpsUrl = z.string().url().max(500).startsWith("https://")
const body = z
  .object({
    type: z.enum(["release", "changes", "fix"]),
    title: z.string().trim().min(1).max(150),
    body: z.string().max(8000).optional(),
    items: z.array(z.object({ text: z.string().trim().min(1).max(300), url: httpsUrl.optional() }).strict()).max(60).optional(),
    url: httpsUrl.optional(),
    commit: z.string().regex(/^[0-9a-f]{7,64}$/).optional(),
  })
  .strict()

export async function POST(request: NextRequest) {
  const secret = process.env.SECURITY_REPORT_SECRET?.trim()
  if (!secret || secret.length < 16) return NextResponse.json({ error: "Inte påslagen" }, { status: 404 })
  if (!safeEqual(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) return NextResponse.json({ error: "Obehörig" }, { status: 401 })
  const parsed = body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Ogiltig händelse" }, { status: 400 })
  if (!isSupabaseEnabled || !hasServiceRole()) return NextResponse.json({ error: "Supabase saknas" }, { status: 503 })
  const e = parsed.data
  const key = `${e.type}:${e.commit ?? createHash("sha256").update(JSON.stringify(e)).digest("hex").slice(0, 32)}`
  const error = await enqueueDevlog(createSupabaseAdmin(), { ...e, body: e.body ?? null, url: e.url ?? null, commit: e.commit ?? null }, key)
  if (error) return NextResponse.json({ error }, { status: 500 })
  return NextResponse.json({ queued: true })
}
