import "server-only"

import { createSign } from "node:crypto"

import type { Meeting } from "@/lib/slack/messages"

/**
 * Google Kalender för mötesboten (v83), via ett tjänstkonto – inga nya paket.
 *
 * Inställning (Vercel):
 *   GOOGLE_SERVICE_ACCOUNT_JSON  – hela JSON-nyckeln för tjänstkontot (hemlig)
 *   GOOGLE_CALENDAR_IDS          – kalendrarna, kommaseparerade (t.ex. max@coavira.fit,simon@coavira.fit)
 *   GOOGLE_DELEGATION            – "1" = domänomfattande delegering (se nedan)
 *   GOOGLE_DELEGATE_USER         – valfri: konto som läser gemensamma kalendrar (…@group.calendar.google.com)
 *
 * Två sätt att ge tjänstkontot läsrätt:
 *   - Delning: varje kalender delas med tjänstkontots e-post ("Se alla händelseuppgifter").
 *   - Delegering (GOOGLE_DELEGATION=1): en Workspace-admin godkänner tjänstkontots
 *     klient-id för calendar.readonly (admin.google.com → Säkerhet → API-kontroller →
 *     Domänomfattande delegering). Då läser boten varje persons kalender som den
 *     personen – ingen behöver dela något. Bara kalendrarna i GOOGLE_CALENDAR_IDS läses.
 * Bara läsbehörighet används.
 */
const SCOPE = "https://www.googleapis.com/auth/calendar.readonly"
const tokenUrl = () => process.env.GOOGLE_TOKEN_URL?.trim() || "https://oauth2.googleapis.com/token"
const apiBase = () => process.env.GOOGLE_API_BASE?.trim() || "https://www.googleapis.com"

export type ServiceAccount = { client_email: string; private_key: string }

export function parseServiceAccount(raw: string | undefined): ServiceAccount | null {
  if (!raw?.trim()) return null
  try {
    const j = JSON.parse(raw) as Partial<ServiceAccount>
    if (!j.client_email || !j.private_key) return null
    // Vercel-variabler med \n som text.
    return { client_email: j.client_email, private_key: j.private_key.replace(/\\n/g, "\n") }
  } catch {
    return null
  }
}

export const calendarIds = (raw = process.env.GOOGLE_CALENDAR_IDS) =>
  (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 20)

const b64url = (s: string | Buffer) => Buffer.from(s).toString("base64url")

/** JWT (RS256) för tjänstkontots token-utbyte. */
export function serviceAccountJwt(sa: ServiceAccount, nowSec = Math.floor(Date.now() / 1000), subject?: string | null): string {
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))
  const body = b64url(JSON.stringify({ iss: sa.client_email, ...(subject ? { sub: subject } : {}), scope: SCOPE, aud: tokenUrl(), iat: nowSec, exp: nowSec + 3600 }))
  const signer = createSign("RSA-SHA256")
  signer.update(`${head}.${body}`)
  return `${head}.${body}.${signer.sign(sa.private_key).toString("base64url")}`
}

async function accessToken(sa: ServiceAccount, subject?: string | null): Promise<string> {
  const res = await fetch(tokenUrl(), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: serviceAccountJwt(sa, undefined, subject) }),
    signal: AbortSignal.timeout(10_000),
  })
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; error_description?: string; error?: string }
  if (!res.ok || !j.access_token) {
    const why = j.error_description ?? j.error ?? String(res.status)
    // unauthorized_client = klient-id:t är inte godkänt för delegering (eller fel scope).
    throw new Error(`Google-token${subject ? ` för ${subject}` : ""}: ${why}${j.error === "unauthorized_client" ? " – godkänn tjänstkontots klient-id för calendar.readonly i admin.google.com" : ""}`)
  }
  return j.access_token
}

/** Gemensamma kalendrar och resurser har inget eget konto att läsa som. */
const isSharedCalendar = (id: string) => /@(group|resource)\.calendar\.google\.com$/i.test(id) || !id.includes("@")

/**
 * Vilket konto läser kalendern? Utan delegering: tjänstkontot självt (null).
 * Med delegering: personen själv, eller GOOGLE_DELEGATE_USER (annars första
 * personen i listan) för gemensamma kalendrar.
 */
export function subjectFor(id: string, ids: string[], env: Record<string, string | undefined> = process.env): string | null {
  if (env.GOOGLE_DELEGATION?.trim() !== "1") return null
  if (!isSharedCalendar(id)) return id
  return env.GOOGLE_DELEGATE_USER?.trim() || ids.find((x) => !isSharedCalendar(x)) || null
}

type GEvent = {
  id: string
  iCalUID?: string
  status?: string
  /** "default" | "focusTime" | "outOfOffice" | "workingLocation" | "fromGmail" | "birthday" … */
  eventType?: string
  /** "transparent" = visas som ledig, dvs. ingen riktig bokning. */
  transparency?: string
  summary?: string
  created?: string
  updated?: string
  htmlLink?: string
  hangoutLink?: string
  location?: string
  start?: { dateTime?: string; date?: string }
  end?: { dateTime?: string; date?: string }
  attendees?: { email?: string; self?: boolean; resource?: boolean; responseStatus?: string }[]
  organizer?: { displayName?: string; email?: string }
  creator?: { displayName?: string; email?: string }
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] }
}

const domainOf = (email: string) => email.split("@")[1]?.toLowerCase() ?? ""

const BLOCK_TYPES = new Set(["focusTime", "outOfOffice", "workingLocation", "birthday"])

/**
 * v97: ett kalenderblock (egen blockad tid, fokustid, frånvaro, "ledig"-händelser) är inget möte.
 * Ett möte har minst en annan deltagare än en själv (rum räknas inte) eller en möteslänk.
 */
export function isCalendarBlock(e: Pick<GEvent, "eventType" | "transparency" | "attendees" | "hangoutLink" | "conferenceData">): boolean {
  if (e.eventType && BLOCK_TYPES.has(e.eventType)) return true
  if (e.transparency === "transparent") return true
  const guests = (e.attendees ?? []).filter((a) => !a.self && !a.resource && !a.email?.endsWith(".calendar.google.com"))
  const link = Boolean(e.hangoutLink || e.conferenceData?.entryPoints?.some((p) => p.uri))
  return !guests.length && !link
}

/**
 * Google-händelse → möte. Inställda och sådana man tackat nej till hoppas över.
 * `internalDomains`: de egna kalendrarnas domäner – en gäst utanför dem gör mötet externt.
 */
export function eventToMeeting(e: GEvent, calendar: string | null, calendarOwner: string | null = null, internalDomains: string[] = []): Meeting | null {
  if (e.status === "cancelled") return null
  if (e.attendees?.some((a) => a.self && a.responseStatus === "declined")) return null
  const allDay = Boolean(e.start?.date && !e.start?.dateTime)
  // Heldagshändelser (ledighet m.m.) listas som förut men räknas aldrig som möten.
  if (!allDay && isCalendarBlock(e)) return null
  const start = e.start?.dateTime ?? (e.start?.date ? `${e.start.date}T12:00:00Z` : null)
  if (!start) return null
  const who = e.organizer?.displayName ?? e.creator?.displayName ?? (e.organizer?.email ?? e.creator?.email)?.split("@")[0] ?? null
  return {
    source: "gcal",
    id: e.id,
    title: e.summary?.trim() || "(Utan titel)",
    start,
    end: e.end?.dateTime ?? null,
    allDay,
    location: e.location?.slice(0, 120) ?? null,
    meetUrl: e.hangoutLink ?? e.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")?.uri ?? null,
    htmlUrl: e.htmlLink ?? null,
    calendar,
    attendees: e.attendees?.filter((a) => !a.resource).length ?? 0,
    organizer: who,
    created: e.created ?? null,
    updated: e.updated ?? e.created ?? null,
    owners: calendarOwner ? [calendarOwner.toLowerCase()] : [],
    uid: e.iCalUID ?? null,
    // E-postadresserna används bara här och följer aldrig med till Slack.
    external: (e.attendees ?? []).some((a) => !a.self && !a.resource && a.email && !a.email.endsWith(".calendar.google.com") && !internalDomains.includes(domainOf(a.email))),
  }
}

/**
 * Möten i alla delade kalendrar mellan from och to. Samma möte i flera
 * kalendrar (t.ex. båda grundarna bjudna) räknas en gång, med båda som ägare.
 */
export async function fetchCalendarMeetings(from: Date, to: Date, opts: { updatedMin?: Date } = {}): Promise<{ meetings: Meeting[]; errors: string[] }> {
  const sa = parseServiceAccount(process.env.GOOGLE_SERVICE_ACCOUNT_JSON)
  const ids = calendarIds()
  if (!sa || !ids.length) return { meetings: [], errors: [] }
  const errors: string[] = []
  const seen = new Map<string, Meeting>()
  const internal = [...new Set(ids.filter((id) => !isSharedCalendar(id)).map(domainOf))]
  const tokens = new Map<string, Promise<string>>()
  for (const id of ids) {
    const subject = subjectFor(id, ids)
    const tokenKey = subject ?? ""
    if (!tokens.has(tokenKey)) tokens.set(tokenKey, accessToken(sa, subject))
    let token: string
    try {
      token = await tokens.get(tokenKey)!
    } catch (e) {
      errors.push(`${id}: ${e instanceof Error ? e.message : String(e)}`)
      continue
    }
    // Personkalendrar ägs av personen (för "Simons möten"); gemensamma av ingen.
    const owner = isSharedCalendar(id) ? null : id
    let pageToken: string | undefined
    for (let page = 0; page < 4; page++) {
      const url = new URL(`${apiBase()}/calendar/v3/calendars/${encodeURIComponent(id)}/events`)
      url.search = new URLSearchParams({
        singleEvents: "true",
        orderBy: "startTime",
        timeMin: from.toISOString(),
        timeMax: to.toISOString(),
        maxResults: "250",
        ...(opts.updatedMin ? { updatedMin: opts.updatedMin.toISOString() } : {}),
        ...(pageToken ? { pageToken } : {}),
      }).toString()
      const res = await fetch(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) })
      if (!res.ok) {
        errors.push(`${id}: ${res.status}`)
        break
      }
      const j = (await res.json()) as { items?: GEvent[]; summary?: string; nextPageToken?: string }
      for (const e of j.items ?? []) {
        const m = eventToMeeting(e, j.summary ?? id.split("@")[0], owner, internal)
        if (!m) continue
        // iCalUID är samma i alla kalendrar; id kan skilja sig. Nyckel: titel + start.
        const key = `${m.title}|${m.start}`
        const prev = seen.get(key)
        if (!prev) seen.set(key, m)
        else {
          for (const o of m.owners ?? []) if (!prev.owners?.includes(o)) prev.owners = [...(prev.owners ?? []), o]
          prev.external ||= m.external
          if (m.updated && (!prev.updated || m.updated > prev.updated)) prev.updated = m.updated
        }
      }
      pageToken = j.nextPageToken
      if (!pageToken) break
    }
  }
  return { meetings: [...seen.values()], errors }
}
