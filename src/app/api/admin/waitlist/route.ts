import { NextResponse, type NextRequest } from "next/server"
import { z } from "zod"

import { getAdminContext } from "@/lib/crm/auth"
import { toCsv } from "@/lib/plus"
import { safeCell, sourceLabel } from "@/lib/waitlist/schema"
import { listWaitlist, removeFromWaitlist } from "@/lib/waitlist/store"

const notFound = () => NextResponse.json({ error: "Hittades inte" }, { status: 404 })
const when = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Stockholm" })

/** GET – hela väntelistan som CSV (bara administratörer). */
export async function GET() {
  if (!(await getAdminContext())) return notFound()
  try {
    const rows = await listWaitlist()
    const csv = toCsv(
      ["E-post", "Skrev upp sig", "Källa", "Kampanj", "Gratismånad inlöst"],
      rows.map((r) => [safeCell(r.email), when.format(new Date(r.created_at)), safeCell(sourceLabel(r)), safeCell(r.utm_campaign), r.claimed_at ? when.format(new Date(r.claimed_at)) : ""])
    )
    return new Response(csv, {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="coavira-vantelista.csv"', "Cache-Control": "no-store" },
    })
  } catch (e) {
    console.error("waitlist export", e instanceof Error ? e.message : String(e))
    return NextResponse.json({ error: "Kunde inte hämta listan" }, { status: 500 })
  }
}

/** DELETE ?id=… – ta bort en person från listan (t.ex. på begäran, GDPR art. 17). */
export async function DELETE(request: NextRequest) {
  if (!(await getAdminContext())) return notFound()
  const id = z.uuid().safeParse(request.nextUrl.searchParams.get("id"))
  if (!id.success) return NextResponse.json({ error: "Ogiltigt id" }, { status: 400 })
  try {
    await removeFromWaitlist(id.data)
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error("waitlist delete", e instanceof Error ? e.message : String(e))
    return NextResponse.json({ error: "Kunde inte ta bort" }, { status: 500 })
  }
}
