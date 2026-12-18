/**
 * Slackrapporterna (v85) – rena funktioner som bygger Block Kit-meddelanden.
 *
 * Mötesboten:
 *   morningReport  – vardagar 07:00: dagens möten + knapparna "Simons möten" / "Max möten"
 *   sundayReport   – söndagar 18:00: veckan som gått + kommande vecka, samma knappar
 *   fridayReport   – fredagar 20:00: genomförda möten + pipelinens rörelser
 *   personMeetings – svaret på en knapp (ephemeral – syns bara för den som klickade)
 * Dev Helper:
 *   patchNotes     – alla oskickade händelser i ett meddelande
 *
 * Knapparna: action_id "meetings_person:<nyckel>" och värdet
 *   {"p":"simon","s":"day"|"week","d":"YYYY-MM-DD"}
 * Mötena hämtas på nytt vid klicket, så listan är alltid aktuell.
 */
import { STATUS_LABEL, type Status } from "@/lib/crm/types"
import { compact, context, esc, meetingLine, section, swedishTime, type Meeting, type SlackBlock, type SlackMessage } from "@/lib/slack/messages"
import { isOwnedBy, ownerNames, possessive, type Person } from "@/lib/slack/people"
import { addDays, isIsoDate, isoWeek, mondayOf, stockholmMidnight, stockholmParts } from "@/lib/slack/schedule"

const TZ = "Europe/Stockholm"
const MAX_LINES = 25

export const PERSON_ACTION_PREFIX = "meetings_person:"
export const PATCHNOTES_SEND_ACTION = "patchnotes_send"

export type Scope = "day" | "week"
export type ButtonValue = { p: string; s: Scope; d: string }

/** Dag i klartext: "tisdag 8 december". */
const dayLong = (date: string) => stockholmMidnight(date).toLocaleDateString("sv-SE", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" })
/** "tis 8 dec". */
const dayShort = (date: string) =>
  stockholmMidnight(date)
    .toLocaleDateString("sv-SE", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" })
    .replace(/\./g, "")
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`
const meetingsWord = (n: number) => plural(n, "möte", "möten")

const sortByStart = (ms: Meeting[]) => [...ms].sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
const dateOf = (m: Meeting) => stockholmParts(new Date(m.start)).date
/** Heldagshändelser (ledighet, påminnelser) listas men räknas inte som möten. */
const countable = (ms: Meeting[]) => ms.filter((m) => !m.allDay)

/** "Simon 2 · Max 1" (+ möten utan känd ägare). */
function perPerson(ms: Meeting[], people: Person[]): string {
  const parts = people.map((p) => `${esc(p.name)} ${ms.filter((m) => isOwnedBy(m.owners, p)).length}`)
  const other = ms.filter((m) => !people.some((p) => isOwnedBy(m.owners, p))).length
  if (other) parts.push(`övriga ${other}`)
  return parts.join(" · ")
}

function lines(ms: Meeting[], people: Person[], crmBase: string | null): string {
  const sorted = sortByStart(ms)
  const shown = sorted.slice(0, MAX_LINES).map((m) => meetingLine(m, crmBase, ownerNames(m.owners, people)))
  if (sorted.length > MAX_LINES) shown.push(`_…och ${sorted.length - MAX_LINES} till_`)
  return shown.join("\n").slice(0, 2900)
}

export function personButtons(people: Person[], scope: Scope, date: string): SlackBlock | null {
  if (!people.length) return null
  return {
    type: "actions",
    block_id: `meetings_people:${scope}:${date}`,
    elements: people.map((p) => ({
      type: "button",
      action_id: `${PERSON_ACTION_PREFIX}${p.key}`,
      text: { type: "plain_text", text: `${possessive(p.name)} möten`, emoji: true },
      value: JSON.stringify({ p: p.key, s: scope, d: date } satisfies ButtonValue),
    })),
  }
}

export function parseButtonValue(raw: unknown): ButtonValue | null {
  if (typeof raw !== "string" || raw.length > 200) return null
  try {
    const v = JSON.parse(raw) as Partial<ButtonValue>
    if (typeof v.p !== "string" || !/^[a-z0-9-]{1,30}$/.test(v.p)) return null
    if (v.s !== "day" && v.s !== "week") return null
    if (!isIsoDate(v.d)) return null
    return { p: v.p, s: v.s, d: v.d }
  } catch {
    return null
  }
}

/** Tidsintervallet en knapp gäller. */
export function scopeRange(v: Pick<ButtonValue, "s" | "d">): { from: Date; to: Date } {
  return { from: stockholmMidnight(v.d), to: stockholmMidnight(addDays(v.d, v.s === "day" ? 1 : 7)) }
}

// ------------------------------------------------------------ morgon ---
export function morningReport(o: { date: string; meetings: Meeting[]; people: Person[]; crmBase: string | null; errors?: string[] }): SlackMessage {
  const today = o.meetings.filter((m) => dateOf(m) === o.date)
  const n = countable(today).length
  const head = `☀️ *God morgon! Dagens möten – ${dayLong(o.date)}*`
  return {
    text: `☀️ Dagens möten: ${n ? meetingsWord(n) : "inga bokade"}`,
    blocks: compact([
      section(
        n
          ? `${head}\n*${meetingsWord(n)} idag*${o.people.length ? ` (${perPerson(countable(today), o.people)})` : ""}`
          : `${head}\nInga bokade möten idag. 🙌`
      ),
      today.length ? section(lines(today, o.people, o.crmBase)) : null,
      personButtons(o.people, "day", o.date),
      context([o.people.length ? "Knapparna visar listan bara för dig" : "", o.errors?.length ? `⚠️ ${o.errors.length} kalender kunde inte läsas` : ""].filter(Boolean)),
    ]),
  }
}

// ------------------------------------------------------------ söndag ---
export type PipelineSummary = {
  new_leads: number
  moves: { from: Status | null; to: Status; count: number }[]
  won: number
  lost: number
  converted: number
  calls_booked: number
  calls_held: number
  no_shows: number
  dms_sent: number
  replies: number
  by_status: Partial<Record<Status, number>>
}

export function sundayReport(o: {
  date: string
  now: Date
  lastWeek: Meeting[]
  nextWeek: Meeting[]
  pipeline: PipelineSummary | null
  people: Person[]
  crmBase: string | null
}): SlackMessage {
  const nextMonday = addDays(mondayOf(o.date), 7)
  const held = countable(o.lastWeek).filter((m) => Date.parse(m.start) < o.now.getTime() && !m.noShow)
  const upcoming = countable(o.nextWeek)
  const dayLines: string[] = []
  for (let i = 0; i < 7; i++) {
    const d = addDays(nextMonday, i)
    const ms = sortByStart(o.nextWeek.filter((m) => dateOf(m) === d))
    const c = countable(ms)
    if (!ms.length) continue
    const times = c.slice(0, 8).map((m) => swedishTime(m.start)).join(", ")
    dayLines.push(`• *${cap(dayShort(d))}:* ${c.length ? `${meetingsWord(c.length)} – ${times}${c.length > 8 ? " …" : ""}` : "bara heldagshändelser"}`)
  }
  const pipe = o.pipeline
  const lastWeekFacts = [
    `${plural(held.length, "möte genomfört", "möten genomförda")}${o.people.length && held.length ? ` (${perPerson(held, o.people)})` : ""}`,
    pipe ? plural(pipe.new_leads, "ny lead", "nya leads") : null,
    pipe && pipe.won ? plural(pipe.won, "ny kund", "nya kunder") : null,
  ].filter(Boolean)
  return {
    text: `🗓️ Veckoöversikt: ${meetingsWord(upcoming.length)} bokade kommande vecka`,
    blocks: compact([
      { type: "header", text: { type: "plain_text", text: `🗓️ Veckoöversikt inför vecka ${isoWeek(nextMonday)}`, emoji: true } },
      section(`*Veckan som gått (v. ${isoWeek(o.date)}):* ${lastWeekFacts.join(" · ")}`),
      section(
        `*Kommande vecka (v. ${isoWeek(nextMonday)}):* ${upcoming.length ? `${meetingsWord(upcoming.length)} bokade` : "inget bokat ännu"}${
          o.people.length && upcoming.length ? ` (${perPerson(upcoming, o.people)})` : ""
        }${dayLines.length ? `\n${dayLines.join("\n")}` : ""}`.slice(0, 2900)
      ),
      personButtons(o.people, "week", nextMonday),
      o.people.length ? context(["Knapparna visar kommande veckas möten bara för dig"]) : null,
    ]),
  }
}

// ------------------------------------------------------------ fredag ---
const statusName = (s: Status | null) => (s ? (STATUS_LABEL[s] ?? s) : "–")

/**
 * v97: kontaktsteget räknas inte. Bara förflyttningar efter kontakt visas – till Svarat, Samtal bokat,
 * Kund, eller till Ej aktuell för en lead som redan var kontaktad.
 */
const AFTER_CONTACT: Status[] = ["replied", "meeting", "customer"]
export function pipelineMoves(moves: PipelineSummary["moves"]): PipelineSummary["moves"] {
  return moves.filter(
    (m) => m.from !== m.to && (AFTER_CONTACT.includes(m.to) || (m.to === "not_relevant" && m.from !== null && (m.from === "emailed" || AFTER_CONTACT.includes(m.from))))
  )
}

export function fridayReport(o: { date: string; now: Date; week: Meeting[]; pipeline: PipelineSummary | null; people: Person[] }): SlackMessage {
  const held = countable(o.week).filter((m) => Date.parse(m.start) < o.now.getTime() && !m.noShow)
  const noShows = countable(o.week).filter((m) => m.noShow).length
  const p = o.pipeline
  const meetingFields = o.people.map((person) => ({ type: "mrkdwn", text: `*${esc(person.name)}:* ${held.filter((m) => isOwnedBy(m.owners, person)).length}` }))
  const unowned = held.filter((m) => !o.people.some((person) => isOwnedBy(m.owners, person))).length
  if (unowned && o.people.length) meetingFields.push({ type: "mrkdwn", text: `*Övriga:* ${unowned}` })

  const pipelineBlocks: SlackBlock[] = []
  if (p) {
    const facts = [
      `• Nya leads: *${p.new_leads}*`,
      `• Vunna (kund): *${p.won}*${p.converted ? `  _(${p.converted} har skapat PT-konto)_` : ""}`,
      `• Förlorade (ej aktuell): *${p.lost}*`,
      `• Samtal: *${p.calls_booked}* bokade · *${p.calls_held}* genomförda · *${p.no_shows}* uteblev`,
      `• Svar från leads: *${p.replies}*`,
    ]
    pipelineBlocks.push(section(`*📈 Pipelinen – senaste 7 dagarna*\n${facts.join("\n")}`))
    const moves = pipelineMoves(p.moves).slice(0, 12)
    pipelineBlocks.push(
      section(
        moves.length
          ? `*Förflyttningar mellan steg (${moves.reduce((s, m) => s + m.count, 0)})*\n${moves.map((m) => `• ${esc(statusName(m.from))} → ${esc(statusName(m.to))}: *${m.count}*`).join("\n")}`
          : "*Förflyttningar mellan steg*\nIngen lead har gått vidare efter kontakt den här veckan."
      )
    )
    const now = Object.entries(p.by_status)
      .filter(([s, n]) => n && AFTER_CONTACT.includes(s as Status))
      .map(([s, n]) => `${statusName(s as Status)} ${n}`)
    if (now.length) pipelineBlocks.push(context([`Just nu: ${esc(now.join(" · "))}`]) as SlackBlock)
  } else {
    pipelineBlocks.push(section("*📈 Pipelinen*\n⚠️ Pipelinen kunde inte läsas den här gången."))
  }

  return {
    text: `📊 Veckoanalys v. ${isoWeek(o.date)}: ${plural(held.length, "genomfört möte", "genomförda möten")}${p ? `, ${plural(p.new_leads, "ny lead", "nya leads")}` : ""}`,
    blocks: compact([
      { type: "header", text: { type: "plain_text", text: `📊 Veckoanalys – vecka ${isoWeek(o.date)}`, emoji: true } },
      section(`*✅ Genomförda möten: ${held.length}*${noShows ? `  _(${noShows} CRM-samtal uteblev)_` : ""}`),
      meetingFields.length ? { type: "section", fields: meetingFields.slice(0, 10) } : null,
      { type: "divider" },
      ...pipelineBlocks,
    ]),
  }
}

// -------------------------------------------------- knappens svar ---
export function personMeetings(o: { person: Person; value: ButtonValue; meetings: Meeting[]; people: Person[]; crmBase: string | null; now: Date }): SlackMessage {
  const { person, value } = o
  const { from, to } = scopeRange(value)
  const mine = sortByStart(o.meetings.filter((m) => isOwnedBy(m.owners, person) && Date.parse(m.start) >= from.getTime() && Date.parse(m.start) < to.getTime()))
  const n = countable(mine).length
  const today = stockholmParts(o.now).date
  const label =
    value.s === "day"
      ? `${value.d === today ? "idag, " : ""}${dayLong(value.d)}`
      : `vecka ${isoWeek(value.d)} (${dayShort(value.d)} – ${dayShort(addDays(value.d, 6))})`
  const head = `*${esc(possessive(person.name))} möten – ${label}*`
  if (!mine.length) {
    return {
      text: `${possessive(person.name)} möten: inga`,
      blocks: [section(`${head}\n${esc(person.name)} har inga möten bokade ${value.s === "day" ? "den dagen" : "den veckan"}. 🙌`)],
    }
  }
  const body: SlackBlock[] = [section(`${head}\n${meetingsWord(n)}${mine.length > n ? ` + ${plural(mine.length - n, "heldagshändelse", "heldagshändelser")}` : ""}`)]
  if (value.s === "day") body.push(section(lines(mine, [], o.crmBase)))
  else {
    for (let i = 0; i < 7 && body.length < 9; i++) {
      const d = addDays(value.d, i)
      const ms = mine.filter((m) => dateOf(m) === d)
      if (ms.length) body.push(section(`*${cap(dayLong(d))}*\n${lines(ms, [], o.crmBase)}`))
    }
  }
  return { text: `${possessive(person.name)} möten: ${meetingsWord(n)}`, blocks: body }
}

// -------------------------------------------------- Dev Helper ---
export type DevlogItem = { text: string; url?: string | null }
export type DevlogEvent = {
  type: "release" | "changes" | "security" | "fix"
  title: string
  /** Färdig Slack-mrkdwn (escapad av avsändaren). */
  body?: string | null
  items?: DevlogItem[]
  status?: "pass" | "fail" | null
  checks?: { name: string; status: "pass" | "fail" | "skip"; detail?: string }[]
  url?: string | null
  commit?: string | null
  at: string
}

const FIX_RE = /^(fix|hotfix|bugfix)\b|^\w+\(fix\)|\b(fixa[rt]?|fixade|rättar|rättade|åtgärdar|bugg)\b/i
const link = (url: string | null | undefined, text: string) => (url && /^https:\/\/[^\s|<>]+$/.test(url) ? `<${url}|${text}>` : text)
const bullets = (xs: string[], max: number) => xs.slice(0, max).join("\n") + (xs.length > max ? `\n_…och ${xs.length - max} till_` : "")

/** v98: "v96: kvalitet och användarvänlighet – CI …" → "Kvalitet och användarvänlighet – CI …" (utan versionsnummer). */
export function releaseSummary(title: string): string {
  const t = title.replace(/^v?\d+[a-z]?\s*:\s*/i, "").trim()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

/** Alla oskickade händelser → ett "Patch Notes"-meddelande. null = inget att skicka. */
export function patchNotes(events: DevlogEvent[], now: Date): SlackMessage | null {
  if (!events.length) return null
  const sorted = [...events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  const releases = sorted.filter((e) => e.type === "release")
  const security = sorted.filter((e) => e.type === "security")

  // Commits från alla händelser – samma commit en gång.
  const seen = new Set<string>()
  const fixes: string[] = []
  const changes: string[] = []
  for (const e of sorted) {
    if (e.type === "fix") {
      fixes.push(`• ${link(e.url, esc(e.title))}`)
      continue
    }
    if (e.type !== "changes" && e.type !== "release") continue
    for (const it of e.items ?? []) {
      const key = it.url ?? it.text
      if (seen.has(key)) continue
      seen.add(key)
      const line = `• ${link(it.url, esc(it.text))}`
      if (FIX_RE.test(it.text)) fixes.push(line)
      // Versioner har redan sin egen beskrivning – deras commits listas bara om de är fixar.
      else if (e.type === "changes") changes.push(line)
    }
  }

  const blocks: SlackBlock[] = [
    { type: "header", text: { type: "plain_text", text: `📝 Patch Notes – ${now.toLocaleDateString("sv-SE", { timeZone: TZ, day: "numeric", month: "long" })}`, emoji: true } },
    context([`${plural(events.length, "händelse", "händelser")} sedan ${dayShort(stockholmParts(new Date(sorted[0].at)).date)}`]) as SlackBlock,
  ]
  // v98: en samlad, kort lista – en rad per version (rubriken, utan versionsnummer), nyast först.
  const news = [...new Set([...releases].reverse().map((r) => releaseSummary(r.title)).filter(Boolean))].map((t) => `• ${esc(t)}`)
  if (news.length) blocks.push(section(`🚀 *Nytt sedan sist*\n${bullets(news, 12)}`.slice(0, 2900)))
  else if (changes.length) blocks.push(section(`🛠️ *Ändringar*\n${bullets(changes, 8)}`.slice(0, 2900)))
  if (fixes.length) blocks.push(section(`🐛 *Fixar*\n${bullets(fixes, 5)}`.slice(0, 2900)))
  if (releases.length) {
    blocks.push(context([link(releases[releases.length - 1].url, "Läs allt i versionshistoriken")]) as SlackBlock)
  }
  if (security.length) {
    const failed = security.filter((s) => s.status === "fail").length
    const last = security[security.length - 1]
    const lastWhen = `${dayShort(stockholmParts(new Date(last.at)).date)} kl. ${swedishTime(last.at)}`
    const head = `🛡️ *Säkerhetskontroller:* ${plural(security.length, "körning", "körningar")} · ${security.length - failed} ✅${failed ? ` · ${failed} 🚨` : ""}`
    const latest =
      last.status === "fail"
        ? `Senaste (${lastWhen}): 🚨 *röd* – ${link(last.url, "öppna körningen")}\n${bullets(
            (last.checks ?? []).filter((c) => c.status === "fail").map((c) => `• *${esc(c.name)}*${c.detail ? ` – ${esc(c.detail)}` : ""}`),
            8
          )}`
        : `Senaste (${lastWhen}): ✅ allt grönt${last.url ? ` – ${link(last.url, "körningen")}` : ""}`
    blocks.push(section(`${head}\n${latest}`.slice(0, 2900)))
  }
  if (blocks.length === 2) blocks.push(section("Inga ändringar att rapportera."))
  const summary = [
    news.length ? plural(news.length, "nyhet", "nyheter") : null,
    fixes.length ? plural(fixes.length, "fix", "fixar") : null,
    !news.length && changes.length ? plural(changes.length, "ändring", "ändringar") : null,
    security.length ? plural(security.length, "säkerhetskontroll", "säkerhetskontroller") : null,
  ].filter(Boolean)
  return { text: `📝 Patch Notes: ${summary.join(", ") || plural(events.length, "händelse", "händelser")}`, blocks: blocks.slice(0, 48) }
}

/** Förhandsvisning (/patchnotes preview): samma meddelande + knapp för att skicka det till kanalen. */
export function patchNotesPreview(message: SlackMessage | null, count: number): SlackMessage {
  if (!message) return { text: "Inga nya händelser", blocks: [section("📝 Inga nya händelser sedan förra Patch Notes – inget att skicka.")] }
  return {
    text: message.text,
    blocks: [
      context([`Förhandsvisning – bara du ser den här. ${plural(count, "händelse", "händelser")} väntar.`]) as SlackBlock,
      ...message.blocks.slice(0, 45),
      {
        type: "actions",
        block_id: "patchnotes_preview",
        elements: [{ type: "button", action_id: PATCHNOTES_SEND_ACTION, style: "primary", text: { type: "plain_text", text: "Skicka till kanalen", emoji: true }, value: "send" }],
      },
    ],
  }
}
