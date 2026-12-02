import { after, NextResponse, type NextRequest } from "next/server"

import { pendingDevlog } from "@/lib/slack/data"
import { section } from "@/lib/slack/messages"
import { mayPublishPatchNotes, sendPatchNotesNow } from "@/lib/slack/patchnotes"
import { patchNotes, patchNotesPreview } from "@/lib/slack/reports"
import { isSlackResponseUrl, respond, verifySlackRequest } from "@/lib/slack/verify"
import { createSupabaseAdmin, hasServiceRole } from "@/lib/supabase/admin"
import { isSupabaseEnabled } from "@/lib/supabase/config"

/**
 * POST /api/crm/slack/commands (v85) – Dev Helpers slash-kommando.
 *
 *   /patchnotes          skickar Patch Notes till kanalen nu och tömmer kön
 *   /patchnotes preview  visar dem bara för dig, med knappen "Skicka till kanalen"
 *   /patchnotes status   hur många händelser som väntar
 *
 * Signeras med SLACK_DEV_SIGNING_SECRET. Svaren är ephemeral (bara den som
 * skrev kommandot ser dem) – själva Patch Notes postas i kanalen.
 */
export const maxDuration = 30

const ephemeral = (text: string) => NextResponse.json({ response_type: "ephemeral", text, blocks: [section(text)] })

export async function POST(request: NextRequest) {
  const raw = await request.text()
  if (!process.env.SLACK_DEV_SIGNING_SECRET?.trim()) return NextResponse.json({ error: "Inte påslagen" }, { status: 404 })
  if (verifySlackRequest(request.headers, raw, ["dev"]) !== "dev") {
    const ts = Number(request.headers.get("x-slack-request-timestamp"))
    console.warn("slack %s: ogiltig signatur (%s)", "commands", Number.isFinite(ts) && Math.abs(Date.now() / 1000 - ts) > 300 ? "för gammal tidsstämpel" : "signaturen matchar inte Signing Secret")
    return NextResponse.json({ error: "Ogiltig signatur" }, { status: 401 })
  }

  const form = new URLSearchParams(raw)
  const command = form.get("command") ?? ""
  const arg = (form.get("text") ?? "").trim().toLowerCase()
  const responseUrl = form.get("response_url")
  if (command !== "/patchnotes") return ephemeral(`Okänt kommando ${command}.`)
  if (!isSupabaseEnabled || !hasServiceRole()) return ephemeral("⚠️ Boten saknar databasanslutning just nu.")
  const db = createSupabaseAdmin()

  if (arg === "help" || arg === "hjälp") {
    return ephemeral(
      "*/patchnotes* – skicka Patch Notes till kanalen nu\n*/patchnotes preview* – förhandsvisa (bara du ser den)\n*/patchnotes status* – hur många händelser som väntar"
    )
  }
  if (arg === "status" || arg === "preview" || arg === "förhandsvisa") {
    const pending = await pendingDevlog(db)
    if (pending.error) return ephemeral(`⚠️ Kunde inte läsa kön: ${pending.error}`)
    if (arg === "status") {
      const n = pending.ids.length
      return ephemeral(n ? `📝 ${n} ${n === 1 ? "händelse väntar" : "händelser väntar"} på nästa Patch Notes.` : "📝 Inga nya händelser sedan förra Patch Notes.")
    }
    const preview = patchNotesPreview(patchNotes(pending.events, new Date()), pending.ids.length)
    return NextResponse.json({ response_type: "ephemeral", ...preview })
  }
  if (arg) return ephemeral(`Okänt val "${arg}". Skriv */patchnotes help*.`)

  if (!mayPublishPatchNotes(form.get("user_id"))) return ephemeral("🔒 Du får inte skicka Patch Notes (SLACK_PATCHNOTES_USERS).")
  if (!isSlackResponseUrl(responseUrl)) return ephemeral("⚠️ Slack skickade ingen svarsadress.")
  // Svara inom 3 sekunder; själva utskicket sker efteråt.
  after(async () => {
    try {
      const r = await sendPatchNotesNow(db, responseUrl)
      const text =
        r.status === "sent"
          ? `✅ Patch Notes skickade (${r.count} ${r.count === 1 ? "händelse" : "händelser"}). Kön är tömd.`
          : r.status === "empty"
            ? "📝 Inga nya händelser sedan förra Patch Notes – inget skickades."
            : `⚠️ Kunde inte skicka: ${r.error ?? "okänt fel"}. Händelserna ligger kvar i kön.`
      await respond(responseUrl, { response_type: "ephemeral", text, blocks: [section(text)] })
    } catch (e) {
      console.error("slack commands", e)
    }
  })
  return ephemeral("⏳ Sammanställer Patch Notes…")
}
