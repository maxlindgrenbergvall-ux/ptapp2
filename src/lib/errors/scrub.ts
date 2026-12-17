/**
 * Felrapporter (v96) får aldrig innehålla personuppgifter. Allt som skickas
 * tvättas här – i webbläsaren innan det skickas OCH på servern innan det
 * sparas (servern litar aldrig på klienten).
 *
 * Bort: e-postadresser, telefonnummer och andra långa siffror, UUID:n, tokens
 * (JWT, nycklar), frågesträngar och fragment i adresser. Sökvägar får ":id" i
 * stället för id-delar, så att samma fel på olika klienters sidor räknas ihop.
 */

export const MAX_MESSAGE = 300
export const MAX_PATH = 200

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/giu
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi
const JWT = /\beyJ[\w-]{5,}\.[\w-]{5,}\.[\w-]{5,}\b/g
// Långa slumpsträngar (nycklar, sessioner): minst 24 tecken med både bokstäver och siffror.
const TOKEN = /\b(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{24,}\b/g
// Telefonnummer, personnummer, kortnummer: fem siffror eller fler (mellanslag/bindestreck tillåtna).
const DIGITS = /\+?\d(?:[\s-]?\d){4,}/g
const URL_TAIL = /(https?:\/\/[^\s?#"'`]+)[?#][^\s"'`]*/g

export function scrubMessage(input: unknown): string {
  let s = String(input ?? "")
    .replace(/\s+/g, " ")
    .trim()
  s = s
    .replace(URL_TAIL, "$1")
    .replace(EMAIL, "[e-post]")
    .replace(JWT, "[token]")
    .replace(UUID, "[id]")
    .replace(TOKEN, "[token]")
    .replace(DIGITS, "[nr]")
  return (s || "Okänt fel").slice(0, MAX_MESSAGE)
}

const ID_SEGMENT = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d+|[\w-]{20,}|[^/]*@[^/]*)$/i

/** Sökvägen utan frågesträng och fragment, med ":id" i stället för id:n. */
export function scrubPath(input: unknown): string {
  const raw = String(input ?? "/")
  let path = raw
  try {
    path = new URL(raw, "https://x.invalid").pathname
  } catch {
    path = raw.split(/[?#]/)[0]
  }
  const clean = path
    .split("/")
    .map((seg) => {
      let s = seg
      try {
        s = decodeURIComponent(seg)
      } catch {
        // behåll som den är
      }
      return ID_SEGMENT.test(s) ? ":id" : s.replace(/[^\p{L}\p{N}._~-]/gu, "")
    })
    .join("/")
  return (clean.startsWith("/") ? clean : `/${clean}`).slice(0, MAX_PATH) || "/"
}

/** Grov webbläsarfamilj ur user agent – hela strängen sparas aldrig. */
export function browserFamily(ua: string): string {
  if (/CoaviraApp/.test(ua)) return /Android/.test(ua) ? "App (Android)" : "App (iOS)"
  if (/Edg\//.test(ua)) return "Edge"
  if (/Firefox\//.test(ua)) return "Firefox"
  if (/SamsungBrowser\//.test(ua)) return "Samsung"
  if (/Chrome\//.test(ua)) return /Mobile/.test(ua) ? "Chrome (mobil)" : "Chrome"
  if (/Safari\//.test(ua)) return /Mobile/.test(ua) ? "Safari (mobil)" : "Safari"
  return "Annan"
}

/** Brus som inte är våra fel: tillägg i webbläsaren, ResizeObserver, nätet borta. */
export function isNoise(message: string, source?: string): boolean {
  if (source && /^(chrome|moz|safari)(-web)?-extension:/.test(source)) return true
  return /ResizeObserver loop|^Script error\.?$|Non-Error promise rejection captured|AbortError|The operation was aborted|NEXT_REDIRECT|NEXT_NOT_FOUND/i.test(message)
}
