/**
 * Slackmeddelanden (v83) – rena funktioner som bygger Block Kit-meddelanden.
 *
 * Två bottar, var sin Slack-app med en inkommande webhook:
 *   "Coavira Möten" (SLACK_MEETINGS_WEBHOOK_URL): schemalagda rapporter (v85,
 *     se reports.ts), PT:er som skapar konto eller blir aktiverade och (v86)
 *     en notis när ett kundmöte läggs in i Google Kalender (se merge.ts).
 *   "Dev Helper" (SLACK_DEV_WEBHOOK_URL): samlade "Patch Notes" (v85).
 *
 * Inga e-postadresser eller telefonnummer skickas till Slack.
 */

export type SlackBlock = Record<string, unknown>
export type SlackMessage = { text: string; blocks: SlackBlock[] }

const TZ = "Europe/Stockholm"

/** "tors 4 dec kl. 10:00" i svensk tid. */
export function swedishWhen(iso: string, opts: { weekday?: boolean } = {}): string {
  const d = new Date(iso)
  const date = d.toLocaleDateString("sv-SE", { timeZone: TZ, ...(opts.weekday === false ? {} : { weekday: "short" }), day: "numeric", month: "short" })
  return `${date.replace(/\./g, "")} kl. ${swedishTime(iso)}`
}

export const swedishTime = (iso: string) => new Date(iso).toLocaleTimeString("sv-SE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" })

export const swedishDay = (iso: string) =>
  new Date(iso).toLocaleDateString("sv-SE", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" })

/** Slack-text: & < > måste escapas. */
export const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

export const section = (text: string): SlackBlock => ({ type: "section", text: { type: "mrkdwn", text } })
export const context = (parts: string[]): SlackBlock | null =>
  parts.length ? { type: "context", elements: [{ type: "mrkdwn", text: parts.join("  ·  ") }] } : null
const button = (label: string, url: string): SlackBlock => ({
  type: "actions",
  elements: [{ type: "button", text: { type: "plain_text", text: label, emoji: true }, url }],
})
export const compact = (blocks: (SlackBlock | null | false | "" | undefined)[]) => blocks.filter(Boolean) as SlackBlock[]

export const leadUrl = (crmBase: string | null, leadId: unknown) => (crmBase && leadId ? `${crmBase}/admin/leads?lead=${encodeURIComponent(String(leadId))}` : null)
const igLink = (handle: unknown) => (handle ? `<https://instagram.com/${encodeURIComponent(String(handle))}|@${esc(handle)}>` : null)

export type Meeting = {
  /** "crm" = bokat samtal på en lead, "gcal" = Google Kalender. */
  source: "crm" | "gcal"
  id: string
  title: string
  start: string
  end?: string | null
  allDay?: boolean
  location?: string | null
  meetUrl?: string | null
  htmlUrl?: string | null
  leadId?: string | null
  calendar?: string | null
  attendees?: number
  organizer?: string | null
  /** v85: e-postadresserna till de som äger mötet (kalendern det låg i / den som bokade samtalet). */
  owners?: string[]
  /** v85: CRM-samtalet loggades som uteblivet. */
  noShow?: boolean
  /** v86: leadens namn (CRM) – för att känna igen samma möte i kalendern. */
  leadName?: string | null
  /** v86: kalenderhändelsens iCalUID (samma i alla kalendrar). */
  uid?: string | null
  /** v86: när händelsen lades in i kalendern. */
  created?: string | null
  /** v93: senast ändrad i kalendern (t.ex. när en kund bjöds in i efterhand). */
  updated?: string | null
  /** v86: minst en gäst utanför de egna kalendrarnas domäner (t.ex. en kund). */
  external?: boolean
}

export const meetingLine = (m: Meeting, crmBase: string | null, who: string[] = []) => {
  const time = m.allDay ? "Heldag" : `${swedishTime(m.start)}${m.end ? `–${swedishTime(m.end)}` : ""}`
  const url = m.source === "crm" ? leadUrl(crmBase, m.leadId) : m.htmlUrl
  const title = url ? `<${url}|${esc(m.title)}>` : esc(m.title)
  const extra = [who.length ? esc(who.join(", ")) : null, m.source === "crm" ? "CRM-samtal" : null, m.noShow ? "uteblev" : null, m.meetUrl ? `<${m.meetUrl}|Videolänk>` : null, m.location ? esc(m.location) : null].filter(Boolean)
  return `• *${time}*  ${title}${extra.length ? `  _(${extra.join(" · ")})_` : ""}`
}

/** Färdigbyggda meddelanden i kön: rapporter (v85) och "möte inlagt i kalendern" (v86). */
const PREBUILT = new Set(["rendered", "calendar_booked"])

/** Händelser från slack_outbox → meddelande. Okänd typ → null (markeras som skickad utan att postas). */
export function renderOutbox(kind: string, p: Record<string, unknown>, crmBase: string | null): SlackMessage | null {
  const m = render(kind, p, crmBase)
  // Notistexten tolkas också av Slack – escapa den (den innehåller ingen formatering).
  // Färdiga rapporter är redan escapade.
  return m && (PREBUILT.has(kind) ? m : { ...m, text: esc(m.text) })
}

function render(kind: string, p: Record<string, unknown>, crmBase: string | null): SlackMessage | null {
  switch (kind) {
    case "pt_signup": {
      const name = esc(p.name ?? "Okänd PT")
      if (p.from_crm) {
        const url = leadUrl(crmBase, p.lead_id)
        const facts = [
          p.city ? `*Stad:* ${esc(p.city)}` : null,
          p.gym ? `*Gym:* ${esc(p.gym)}` : null,
          p.instagram ? `*Instagram:* ${igLink(p.instagram)}` : null,
          p.lead_name && p.lead_name !== p.name ? `*I CRM:et som:* ${esc(p.lead_name)}` : null,
        ].filter(Boolean) as string[]
        const ctx = [
          p.lead_created_at ? `I CRM:et sedan ${swedishWhen(String(p.lead_created_at), { weekday: false }).replace(/ kl\..*/, "")}` : null,
          p.meeting_at ? `Samtal ${swedishWhen(String(p.meeting_at))}` : null,
          "Leaden är markerad som konverterad",
        ].filter(Boolean) as string[]
        return {
          text: `🎉 ${p.name ?? "En PT"} från CRM:et har skapat ett PT-konto!`,
          blocks: compact([
            section(`🎉 *${name}* har skapat ett PT-konto – en PT vi har bearbetat!`),
            facts.length ? { type: "section", fields: facts.map((t) => ({ type: "mrkdwn", text: t })) } : null,
            context(ctx),
            url && button("Öppna i CRM", url),
          ]),
        }
      }
      return {
        text: `👋 Ny PT registrerad: ${p.name ?? "okänd"}`,
        blocks: compact([section(`👋 Ny PT registrerad: *${name}*${p.city ? ` (${esc(p.city)})` : ""}`), context(["Inte i CRM:et"])]),
      }
    }
    case "pt_activated": {
      const name = esc(p.name ?? "En PT")
      const url = leadUrl(crmBase, p.lead_id)
      return {
        text: `✅ ${p.name ?? "En PT"} är aktiverad och syns i Hitta PT`,
        blocks: compact([
          section(`✅ *${name}*${p.city ? ` (${esc(p.city)})` : ""} är aktiverad – Stripe och minst ett paket klart. Profilen syns nu i Hitta PT.`),
          context([p.from_crm ? "Från CRM:et" : "Registrerade sig själv"]),
          url && button("Öppna i CRM", url),
        ]),
      }
    }
    // v85: inga inlägg om enskilda möten längre – morgon-, söndags- och
    // fredagsrapporterna ersätter dem. Gamla poster i kön markeras som skickade.
    case "meeting_booked":
    case "meeting_reminder":
    case "meetings_digest":
      return null
    // v85: färdigbyggda rapporter (src/lib/slack/reports.ts).
    // v86: "📅 Möte inlagt i kalendern" (src/lib/slack/merge.ts).
    case "calendar_booked":
    case "rendered": {
      if (typeof p.text !== "string" || !Array.isArray(p.blocks)) return null
      return { text: p.text, blocks: p.blocks as SlackBlock[] }
    }
    default:
      return null
  }
}

/** Testmeddelande (tick-rutten med ?test=1): boten når kanalen och ser så här många möten. */
export function testMessage(now: Date, meetings: Meeting[], calendars: number, errors: string[]): SlackMessage {
  const upcoming = meetings.filter((m) => Date.parse(m.start) > now.getTime()).sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
  const next = upcoming[0]
  const lines = [
    `🧪 *Testmeddelande från Coavira Möten* – boten är igång.`,
    `${upcoming.length} kommande ${upcoming.length === 1 ? "möte" : "möten"} de närmaste dagarna (CRM + ${calendars} ${calendars === 1 ? "kalender" : "kalendrar"}).`,
    next ? `Nästa: *${esc(next.title)}* ${swedishWhen(next.start)}` : null,
    errors.length ? `⚠️ ${errors.length} fel: ${esc(errors.slice(0, 3).join("; "))}` : null,
  ].filter(Boolean)
  return { text: "🧪 Testmeddelande från Coavira Möten", blocks: [section(lines.join("\n"))] }
}

/** Säkerhetsrapporten (samma text som Dev Helper postar från GitHub Actions). */
export type CheckResult = { name: string; status: "pass" | "fail" | "skip"; detail?: string }
