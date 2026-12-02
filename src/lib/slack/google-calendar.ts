import "server-only"

import { createSign } from "node:crypto"

import type { Meeting } from "@/lib/slack/messages"

/**
 * Google Kalender för mötesboten (v83), via ett tjänstkonto – inga nya paket.
 *
 * Inställning (Vercel):
 *   GOOGLE_SERVICE_ACCOUNT_JSON  – hela JSON-nyckeln för tjänstkontot (hemlig)
 *   GOOGLE_CALENDAR_IDS          – kalendrarna, kommaseparerade (t.ex. max@coavira.fit,simon@coavira.fit)
 * Varje kalender delas med tjänstkontots e-postadress ("Se alla händelseuppgifter").
 * Ingen domänövergripande delegering behövs. Bara läsbehörighet används.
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
export function serviceAccountJwt(sa: ServiceAccount, nowSec = Math.floor(Date.now() / 1000)): string {
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))
  const body = b64url(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: tokenUrl(), iat: nowSec, exp: nowSec + 3600 }))
  const signer = createSign("RSA-SHA256")
  signer.update(`${head}.${body}`)
  return `${head}.${body}.${signer.sign(sa.private_key).toString("base64url")}`
}

async function accessToken(sa: ServiceAccount): Promise<string> {
  const res = await fetch(tokenUrl(), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: serviceAccountJwt(sa) }),
    signal: AbortSignal.timeout(10_000),
  })
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; error_description?: string; error?: string }
  if (!res.ok || !j.access_token) throw new Error(`Google-token: ${j.error_description ?? j.error ?? res.status}`)
  return j.access_token
}

type GEvent = {
  id: string
  status?: string
  summary?: string
  created?: string
  htmlLink?: string
  hangoutLink?: string
  location?: string
  start?: { dateTime?: string; date?: string }
  end?: { dateTime?: string; date?: string }
  attendees?: { self?: boolean; resource?: boolean; responseStatus?: string }[]
  organizer?: { displayName?: string; email?: string }
  creator?: { displayName?: string; email?: string }
  conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] }
}

/** Google-händelse → möte. Inställda och sådana man tackat nej till hoppas över. */
export function eventToMeeting(e: GEvent, calendar: string | null): (Meeting & { created?: string | null }) | null {
  if (e.status === "cancelled") return null
  if (e.attendees?.some((a) => a.self && a.responseStatus === "declined")) return null
  const allDay = Boolean(e.start?.date && !e.start?.dateTime)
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
  }
}

/**
 * Möten i alla delade kalendrar mellan from och to. Samma möte i flera
 * kalendrar (t.ex. båda grundarna bjudna) räknas en gång.
 */
export async function fetchCalendarMeetings(from: Date, to: Date): Promise<{ meetings: (Meeting & { created?: string | null })[]; errors: string[] }> {
  const sa = parseServiceAccount(process.env.GOOGLE_SERVICE_ACCOUNT_JSON)
  const ids = calendarIds()
  if (!sa || !ids.length) return { meetings: [], errors: [] }
  const token = await accessToken(sa)
  const errors: string[] = []
  const seen = new Map<string, Meeting & { created?: string | null }>()
  for (const id of ids) {
    const url = new URL(`${apiBase()}/calendar/v3/calendars/${encodeURIComponent(id)}/events`)
    url.search = new URLSearchParams({ singleEvents: "true", orderBy: "startTime", timeMin: from.toISOString(), timeMax: to.toISOString(), maxResults: "100" }).toString()
    const res = await fetch(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) })
    if (!res.ok) {
      errors.push(`${id}: ${res.status}`)
      continue
    }
    const j = (await res.json()) as { items?: GEvent[]; summary?: string }
    for (const e of j.items ?? []) {
      const m = eventToMeeting(e, j.summary ?? id.split("@")[0])
      if (!m) continue
      // iCalUID är samma i alla kalendrar; id kan skilja sig. Nyckel: titel + start.
      const key = `${m.title}|${m.start}`
      if (!seen.has(key)) seen.set(key, m)
    }
  }
  return { meetings: [...seen.values()], errors }
}
