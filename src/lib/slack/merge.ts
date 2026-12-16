/**
 * v86: CRM-samtal och Google Kalender i samma lista – samma möte en gång.
 *
 * Ett möte bokas ofta på två ställen: en inbjudan i Google Kalender och
 * "Boka samtal" på leaden i CRM:et. Rapporterna ska räkna det en gång, och
 * det som står i CRM:et gäller (titel, lead, ägare, uteblev). Kalendern bidrar
 * bara med det CRM:et saknar: videolänk, plats, kalenderlänk och fler ägare.
 *
 * Samma möte = kalenderhändelsen börjar inom MATCH_MINUTES från CRM-tiden och
 *   - har en gemensam ägare (kalendern det ligger i / den som bokade i CRM:et), eller
 *   - nämner leadens namn i titeln (för- eller efternamn, minst tre bokstäver).
 * Heldagshändelser matchas aldrig.
 */
import { compact, context, esc, leadUrl, section, swedishTime, swedishWhen, type Meeting, type SlackMessage } from "@/lib/slack/messages"

export const MATCH_MINUTES = 15

const fold = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()

/** Leadens namn i kalendertiteln, som eget ord. */
export function mentionsName(title: string, name: string | null | undefined): boolean {
  if (!name) return false
  const words = new Set(fold(title).split(/[^a-z0-9]+/).filter(Boolean))
  return fold(name)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3)
    .some((w) => words.has(w))
}

export function sameMeeting(crm: Meeting, cal: Meeting): boolean {
  if (crm.source !== "crm" || cal.source !== "gcal" || cal.allDay) return false
  if (Math.abs(Date.parse(crm.start) - Date.parse(cal.start)) > MATCH_MINUTES * 60_000) return false
  const shared = (crm.owners ?? []).some((o) => (cal.owners ?? []).includes(o))
  return shared || mentionsName(cal.title, crm.leadName)
}

/**
 * CRM + kalender → en lista där varje möte finns en gång. Kalenderhändelser som
 * hör till ett CRM-samtal försvinner och CRM-samtalet får deras videolänk m.m.
 */
export function mergeMeetings(crm: Meeting[], cal: Meeting[]): Meeting[] {
  const out = crm.map((m) => ({ ...m, owners: [...(m.owners ?? [])] }))
  const rest: Meeting[] = []
  for (const c of cal) {
    // Matcha mot CRM:ets egna uppgifter (inte ägare som lagts till av andra
    // kalenderhändelser). Närmast i tid vinner om flera samtal skulle passa.
    const i = crm
      .map((m, idx) => ({ m, idx }))
      .filter(({ m }) => sameMeeting(m, c))
      .sort((a, b) => Math.abs(Date.parse(a.m.start) - Date.parse(c.start)) - Math.abs(Date.parse(b.m.start) - Date.parse(c.start)))[0]?.idx
    const hit = i === undefined ? undefined : out[i]
    if (!hit) {
      rest.push(c)
      continue
    }
    hit.meetUrl ??= c.meetUrl ?? null
    hit.location ??= c.location ?? null
    hit.htmlUrl ??= c.htmlUrl ?? null
    hit.calendar ??= c.calendar ?? null
    for (const o of c.owners ?? []) if (!hit.owners.includes(o)) hit.owners.push(o)
  }
  return [...out, ...rest]
}

/** Vilka kalenderhändelser ska ge en notis? Nyligen inlagda, framtida och med en kund. */
/**
 * v93: bara kalendern styr notisen. Ett kommande möte med minst en extern gäst (t.ex. en kund)
 * som lagts in eller ändrats sedan `sinceMs` ger en notis – även när kunden bjuds in i efterhand.
 * CRM:et används bara för att visa leadens namn. Varje kalenderhändelse annonseras en gång (kön).
 */
export function bookingsToAnnounce(cal: Meeting[], crm: Meeting[], now: Date, sinceMs: number): { meeting: Meeting; lead: Meeting | null }[] {
  const out: { meeting: Meeting; lead: Meeting | null }[] = []
  for (const m of cal) {
    if (m.source !== "gcal" || m.allDay || !m.external) continue
    const changed = Date.parse(m.updated ?? m.created ?? "")
    if (!(changed >= now.getTime() - sinceMs) || Date.parse(m.start) <= now.getTime()) continue
    out.push({ meeting: m, lead: crm.find((c) => sameMeeting(c, m)) ?? null })
  }
  return out
}

/** Notisen i Slack: "📅 Möte inlagt i kalendern". Inga e-postadresser. */
/** v92: nyckeln som CRM-notisen (borttagen i v93) använde – kollas så att gamla notiser inte upprepas. */
export const crmBookingKey = (lead: Pick<Meeting, "leadId" | "id" | "start">) => `crm_booked:${lead.leadId ?? lead.id}:${Math.floor(Date.parse(lead.start) / 1000)}`
export const calendarBookingKey = (m: Pick<Meeting, "uid" | "id">) => `gcal_booked:${m.uid ?? m.id}`

export function bookingMessage(o: { meeting: Meeting; lead: Meeting | null; who: string[]; crmBase: string | null; test?: boolean; viaCrm?: boolean }): SlackMessage {
  const m = o.meeting
  const title = o.lead ? o.lead.title : m.title
  const when = `${swedishWhen(m.start)}${m.end ? `–${swedishTime(m.end)}` : ""}`
  const heading = "Möte inlagt i kalendern"
  const crm = o.lead ? leadUrl(o.crmBase, o.lead.leadId) : null
  const buttons = [
    crm ? { type: "button", text: { type: "plain_text", text: "Öppna i CRM", emoji: true }, url: crm } : null,
    m.htmlUrl ? { type: "button", text: { type: "plain_text", text: "Öppna i kalendern", emoji: true }, url: m.htmlUrl } : null,
  ].filter(Boolean)
  return {
    text: `📅 ${heading}: ${title} ${when}`,
    blocks: compact([
      section(`📅 *${heading}*\n*${esc(title)}*\n${esc(when)}`),
      context(
        [
          o.who.length ? `Bokat av ${esc(o.who.join(" och "))}` : "",
          o.test ? "🧪 Testutskick" : "",
          o.lead ? "Registrerat i CRM:et ✅" : "Inte registrerat i CRM:et än – tryck “Boka samtal” på leaden",
          m.meetUrl ? `<${m.meetUrl}|Videolänk>` : "",
          m.location ? esc(m.location) : "",
        ].filter(Boolean)
      ),
      buttons.length ? { type: "actions", elements: buttons } : null,
    ]),
  }
}

/** Diagnos utan namn: vad boten ser bland kommande kalenderhändelser. */
export function bookingDiagnosis(cal: Meeting[], crm: Meeting[], now: Date, sinceMs: number) {
  const upcoming = cal.filter((m) => m.source === "gcal" && !m.allDay && Date.parse(m.start) > now.getTime())
  const recent = upcoming.filter((m) => Date.parse(m.updated ?? m.created ?? "") >= now.getTime() - sinceMs)
  return {
    upcoming: upcoming.length,
    recent: recent.length,
    external: recent.filter((m) => m.external).length,
    crm: recent.filter((m) => crm.some((c) => sameMeeting(c, m))).length,
  }
}
