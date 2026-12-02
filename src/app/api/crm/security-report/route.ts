import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { safeEqual } from "@/lib/slack/auth"
import { enqueueDevlog } from "@/lib/slack/data"
import { createSupabaseAdmin, hasServiceRole } from "@/lib/supabase/admin"
import { isSupabaseEnabled } from "@/lib/supabase/config"

/**
 * POST /api/crm/security-report (v83) – Dev Helpers säkerhetskontroller
 * (GitHub Actions) rapporterar sitt resultat hit, med
 *   Authorization: Bearer <SECURITY_REPORT_SECRET>
 * Senaste misslyckade körningen visas som en röd varning i adminpanelen tills
 * en körning går igenom. Utan SECURITY_REPORT_SECRET är rutten avstängd (404).
 * v85: resultatet postas inte längre direkt i Slack – det läggs i Dev Helpers
 * kö och kommer med i nästa samlade "Patch Notes".
 */
const body = z
  .object({
    status: z.enum(["pass", "fail"]),
    checks: z
      .array(z.object({ name: z.string().min(1).max(80), status: z.enum(["pass", "fail", "skip"]), detail: z.string().max(500).optional() }).strict())
      .max(30),
    commit: z.string().regex(/^[0-9a-f]{7,64}$/).optional(),
    run_url: z.string().url().max(500).startsWith("https://").optional(),
  })
  .strict()

export async function POST(request: NextRequest) {
  const secret = process.env.SECURITY_REPORT_SECRET?.trim()
  if (!secret || secret.length < 16) return NextResponse.json({ error: "Inte påslagen" }, { status: 404 })
  if (!safeEqual(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) return NextResponse.json({ error: "Obehörig" }, { status: 401 })
  const parsed = body.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: "Ogiltig rapport" }, { status: 400 })
  if (!isSupabaseEnabled || !hasServiceRole()) return NextResponse.json({ error: "Supabase saknas" }, { status: 503 })
  const r = parsed.data
  const db = createSupabaseAdmin()
  const { data, error } = await db.rpc("record_security_check", {
    p_status: r.status,
    p_checks: r.checks,
    p_commit: r.commit ?? null,
    p_run_url: r.run_url ?? null,
  })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const queueError = await enqueueDevlog(
    db,
    {
      type: "security",
      title: r.status === "pass" ? "Säkerhetskontrollen är grön" : "Säkerhetskontrollen misslyckades",
      status: r.status,
      checks: r.checks,
      url: r.run_url ?? null,
      commit: r.commit ?? null,
    },
    `security:${r.run_url ?? r.commit ?? "x"}:${r.status}:${new Date().toISOString().slice(0, 13)}`
  )
  if (queueError) console.error("security-report devlog", queueError)
  return NextResponse.json({ recorded: true, previous: data ?? null, queued: !queueError })
}
