import { after, NextResponse, type NextRequest } from "next/server"

import { crmUrl, isCrmDeployment } from "@/lib/deployment"
import { loadMeetings } from "@/lib/slack/data"
import { section } from "@/lib/slack/messages"
import { mayPublishPatchNotes, sendPatchNotesNow } from "@/lib/slack/patchnotes"
import { meetingPeople } from "@/lib/slack/people"
import { PATCHNOTES_SEND_ACTION, PERSON_ACTION_PREFIX, parseButtonValue, personMeetings, scopeRange } from "@/lib/slack/reports"
import { isSlackResponseUrl, respond, verifySlackRequest } from "@/lib/slack/verify"
import { createSupabaseAdmin, hasServiceRole } from "@/lib/supabase/admin"
import { isSupabaseEnabled } from "@/lib/supabase/config"
import { APP_URL } from "@/lib/site"

/**
 * POST /api/crm/slack/interactive (v85) – Slacks "Interactivity Request URL"
 * för båda apparna. Slack skickar knapptryck hit (application/x-www-form-urlencoded,
 * fältet payload), signerat med appens Signing Secret.
 *
 *   meetings_person:<nyckel>  ("Simons möten" / "Max möten", Coavira Möten)
 *     → personens möten för dagen/veckan som ett ephemeral-meddelande
 *       (response_type: "ephemeral") – bara den som klickade ser det.
 *   patchnotes_send  ("Skicka till kanalen" i /patchnotes preview, Dev Helper)
 *     → Patch Notes postas i kanalen och kön markeras som skickad.
 *
 * Slack kräver svar inom 3 sekunder: rutten svarar 200 direkt och gör jobbet
 * efteråt (after) via response_url. Utan signeringshemlighet: 404.
 */
export const maxDuration = 30

type Action = { action_id?: string; value?: string }
type Payload = { type?: string; user?: { id?: string }; actions?: Action[]; response_url?: string }

const ephemeral = (text: string) => ({ response_type: "ephemeral", replace_original: false, text, blocks: [section(text)] })

export async function POST(request: NextRequest) {
  const raw = await request.text()
  if (!process.env.SLACK_MEETINGS_SIGNING_SECRET?.trim() && !process.env.SLACK_DEV_SIGNING_SECRET?.trim()) return NextResponse.json({ error: "Inte påslagen" }, { status: 404 })
  const bot = verifySlackRequest(request.headers, raw, ["meetings", "dev"])
  if (!bot) {
    const ts = Number(request.headers.get("x-slack-request-timestamp"))
    console.warn("slack %s: ogiltig signatur (%s)", "interactive", Number.isFinite(ts) && Math.abs(Date.now() / 1000 - ts) > 300 ? "för gammal tidsstämpel" : "signaturen matchar inte Signing Secret")
    return NextResponse.json({ error: "Ogiltig signatur" }, { status: 401 })
  }

  let payload: Payload
  try {
    payload = JSON.parse(new URLSearchParams(raw).get("payload") ?? "") as Payload
  } catch {
    return NextResponse.json({ error: "Ogiltig payload" }, { status: 400 })
  }
  const action = payload.actions?.[0]
  const responseUrl = payload.response_url
  // Andra interaktioner (t.ex. länkknappar) kvitteras bara.
  if (payload.type !== "block_actions" || !action?.action_id || !isSlackResponseUrl(responseUrl)) return new NextResponse(null, { status: 200 })
  if (!isSupabaseEnabled || !hasServiceRole()) {
    after(() => respond(responseUrl, ephemeral("⚠️ Boten saknar databasanslutning just nu.")).catch((e) => console.error("slack interactive", e)))
    return new NextResponse(null, { status: 200 })
  }
  const crmBase = crmUrl() ?? (isCrmDeployment() ? request.nextUrl.origin : APP_URL)

  // ---------------------------------------------- "Simons möten" / "Max möten"
  if (bot === "meetings" && action.action_id.startsWith(PERSON_ACTION_PREFIX)) {
    const value = parseButtonValue(action.value)
    const person = value && meetingPeople().find((p) => p.key === value.p)
    after(async () => {
      try {
        if (!value) return await respond(responseUrl, ephemeral("⚠️ Knappen är för gammal – vänta på nästa rapport."))
        if (!person) return await respond(responseUrl, ephemeral("⚠️ Personen finns inte längre i botens inställningar (SLACK_MEETING_PEOPLE)."))
        const { from, to } = scopeRange(value)
        const loaded = await loadMeetings(createSupabaseAdmin(), from, to)
        const msg = personMeetings({ person, value, meetings: loaded.meetings, people: meetingPeople(), crmBase, now: new Date() })
        const warn = loaded.errors.length ? [section(`⚠️ ${loaded.errors.length === 1 ? "En källa" : `${loaded.errors.length} källor`} kunde inte läsas – listan kan vara ofullständig.`)] : []
        await respond(responseUrl, { response_type: "ephemeral", replace_original: false, text: msg.text, blocks: [...msg.blocks, ...warn] })
        if (loaded.errors.length) console.error("slack interactive", loaded.errors)
      } catch (e) {
        console.error("slack interactive", e)
      }
    })
    return new NextResponse(null, { status: 200 })
  }

  // ------------------------------------------------- "Skicka till kanalen"
  if (bot === "dev" && action.action_id === PATCHNOTES_SEND_ACTION) {
    const allowed = mayPublishPatchNotes(payload.user?.id)
    after(async () => {
      try {
        if (!allowed) return await respond(responseUrl, ephemeral("🔒 Du får inte skicka Patch Notes (SLACK_PATCHNOTES_USERS)."))
        const r = await sendPatchNotesNow(createSupabaseAdmin(), responseUrl)
        const text =
          r.status === "sent"
            ? `✅ Patch Notes skickade till kanalen (${r.count} ${r.count === 1 ? "händelse" : "händelser"}).`
            : r.status === "empty"
              ? "📝 Inget nytt att skicka – kön är redan tom."
              : `⚠️ Kunde inte skicka: ${r.error ?? "okänt fel"}. Händelserna ligger kvar i kön.`
        await respond(responseUrl, { response_type: "ephemeral", replace_original: true, text, blocks: [section(text)] })
      } catch (e) {
        console.error("slack interactive", e)
      }
    })
    return new NextResponse(null, { status: 200 })
  }

  return new NextResponse(null, { status: 200 })
}
