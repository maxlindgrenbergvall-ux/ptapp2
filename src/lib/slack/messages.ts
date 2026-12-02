/**
 * Slackmeddelanden (v83) – rena funktioner som bygger Block Kit-meddelanden.
 *
 * Två bottar, var sin Slack-app med en inkommande webhook:
 *   "Coavira Möten" (SLACK_MEETINGS_WEBHOOK_URL): bokade möten, dagens möten,
 *     påminnelser och PT:er som skapar konto eller blir aktiverade.
 *   "Dev Helper" (SLACK_DEV_WEBHOOK_URL): patchnoteringar och säkerhetskontroller
 *     (skickas från GitHub Actions, se scripts/devhelper/).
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

const section = (text: string): SlackBlock => ({ type: "section", text: { type: "mrkdwn", text } })
const context = (parts: string[]): SlackBlock | null =>
  parts.length ? { type: "context", elements: [{ type: "mrkdwn", text: parts.join("  ·  ") }] } : null
const button = (label: string, url: string): SlackBlock => ({
  type: "actions",
  elements: [{ type: "button", text: { type: "plain_text", text: label, emoji: true }, url }],
})
const compact = (blocks: (SlackBlock | null | false | "" | undefined)[]) => blocks.filter(Boolean) as SlackBlock[]

const leadUrl = (crmBase: string | null, leadId: unknown) => (crmBase && leadId ? `${crmBase}/admin/leads?lead=${encodeURIComponent(String(leadId))}` : null)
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
}

const meetingLine = (m: Meeting, crmBase: string | null) => {
  const time = m.allDay ? "Heldag" : `${swedishTime(m.start)}${m.end ? `–${swedishTime(m.end)}` : ""}`
  const url = m.source === "crm" ? leadUrl(crmBase, m.leadId) : m.htmlUrl
  const title = url ? `<${url}|${esc(m.title)}>` : esc(m.title)
  const extra = [m.source === "crm" ? "CRM-samtal" : null, m.meetUrl ? `<${m.meetUrl}|Videolänk>` : null, m.location ? esc(m.location) : null].filter(Boolean)
  return `• *${time}*  ${title}${extra.length ? `  _(${extra.join(" · ")})_` : ""}`
}

/** Händelser från slack_outbox → meddelande. Okänd typ → null (markeras som skickad utan att postas). */
export function renderOutbox(kind: string, p: Record<string, unknown>, crmBase: string | null): SlackMessage | null {
  const m = render(kind, p, crmBase)
  // Notistexten tolkas också av Slack – escapa den (den innehåller ingen formatering).
  return m && { ...m, text: esc(m.text) }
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
    case "meeting_booked": {
      const start = String(p.start ?? "")
      if (p.source === "crm") {
        const url = leadUrl(crmBase, p.lead_id)
        const where = [p.gym, p.city].filter(Boolean).map(esc).join(", ")
        return {
          text: `📅 ${p.rescheduled ? "Samtal ombokat" : "Nytt samtal bokat"}: ${p.name} ${start ? swedishWhen(start) : ""}`,
          blocks: compact([
            section(`📅 *${p.rescheduled ? "Samtal ombokat" : "Nytt samtal bokat"}:* ${esc(p.name)}${where ? ` (${where})` : ""}\n*${start ? swedishWhen(start) : "Tid saknas"}*`),
            context([p.booked_by ? `Bokat av ${esc(p.booked_by)}` : null, p.instagram ? igLink(p.instagram) : null, "CRM"].filter(Boolean) as string[]),
            url && button("Öppna leaden", url),
          ]),
        }
      }
      const m = p as unknown as Meeting
      return {
        text: `📅 Nytt möte: ${m.title} ${start ? swedishWhen(start) : ""}`,
        blocks: compact([
          section(`📅 *Nytt möte bokat:* ${esc(m.title)}\n*${m.allDay ? `${swedishDay(start)} (heldag)` : swedishWhen(start)}${m.end && !m.allDay ? `–${swedishTime(m.end)}` : ""}*`),
          context(
            [
              m.organizer ? `Bokat av ${esc(m.organizer)}` : null,
              m.attendees ? `${m.attendees} deltagare` : null,
              m.location ? esc(m.location) : null,
              m.calendar ? `Kalender: ${esc(m.calendar)}` : null,
            ].filter(Boolean) as string[]
          ),
          m.meetUrl ? button("Gå med i mötet", m.meetUrl) : m.htmlUrl ? button("Öppna i kalendern", m.htmlUrl) : null,
        ]),
      }
    }
    case "meetings_digest": {
      const meetings = (p.meetings as Meeting[] | undefined) ?? []
      const day = swedishDay(String(p.date ?? new Date().toISOString()))
      const head = `☀️ *Dagens möten – ${day}*`
      if (!meetings.length) return { text: `Dagens möten: inga bokade`, blocks: [section(`${head}\nInga bokade möten idag. 🙌`)] }
      return {
        text: `Dagens möten: ${meetings.length} st`,
        blocks: compact([
          section(`${head}\n${meetings.length} ${meetings.length === 1 ? "möte" : "möten"} idag:`),
          section(meetings.map((m) => meetingLine(m, crmBase)).join("\n").slice(0, 2900)),
          p.tomorrow ? context([`I morgon: ${p.tomorrow} ${p.tomorrow === 1 ? "möte" : "möten"}`]) : null,
        ]),
      }
    }
    case "meeting_reminder": {
      const m = p as unknown as Meeting
      const mins = Math.max(0, Math.round((Date.parse(m.start) - Date.parse(String(p.now ?? new Date().toISOString()))) / 60_000))
      const url = m.source === "crm" ? leadUrl(crmBase, m.leadId) : null
      return {
        text: `⏰ Om ${mins} min: ${m.title}`,
        blocks: compact([
          section(`⏰ *Om ${mins} min:* ${esc(m.title)} kl. ${swedishTime(m.start)}${m.source === "crm" ? "  _(CRM-samtal)_" : ""}`),
          m.meetUrl ? button("Gå med i mötet", m.meetUrl) : url ? button("Öppna leaden", url) : null,
        ]),
      }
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
