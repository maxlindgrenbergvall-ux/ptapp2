/**
 * v95: din vanliga kalender i appen – utan Google- eller Apple-inloggning.
 *
 * Google Kalender, Outlook och iCloud kan alla dela en kalender som en hemlig
 * iCal-adress (.ics). Användaren klistrar in den, servern hämtar filen och
 * appen visar tiderna som "upptaget" i Mina pass. Ingenting skrivs tillbaka.
 *
 * Säkerhet: adressen är en hemlighet (den som har den kan läsa kalendern) – den
 * sparas bara för ägaren (RLS) och skickas aldrig till PT:n. Servern hämtar
 * bara från kända kalendertjänster över https (ingen SSRF mot interna adresser),
 * följer högst tre omdirigeringar (varje steg kontrolleras igen), väntar högst
 * 8 sekunder och läser högst 3 MB.
 */
export type CalendarProvider = "google" | "outlook" | "icloud"
export const PROVIDER_LABEL: Record<CalendarProvider, string> = { google: "Google Kalender", outlook: "Outlook", icloud: "Apple Kalender (iCloud)" }

/** Tjänsterna servern får hämta från. */
export function providerOf(host: string): CalendarProvider | null {
  const h = host.toLowerCase()
  if (h === "calendar.google.com") return "google"
  if (h === "outlook.office365.com" || h === "outlook.live.com" || h === "outlook.office.com") return "outlook"
  if (/^([a-z0-9-]+\.)*icloud\.com$/.test(h)) return "icloud"
  return null
}

export type NormalizedUrl = { ok: true; url: string; provider: CalendarProvider } | { ok: false; error: string }

/** Kontrollera och snygga till en inklistrad adress (webcal:// blir https://). */
export function normalizeCalendarUrl(raw: string): NormalizedUrl {
  const text = raw.trim().replace(/^webcals?:\/\//i, "https://")
  if (!text || text.length > 1000) return { ok: false, error: "Klistra in kalenderns iCal-adress" }
  let u: URL
  try {
    u = new URL(text)
  } catch {
    return { ok: false, error: "Det ser inte ut som en adress – kopiera hela länken" }
  }
  if (u.protocol !== "https:") return { ok: false, error: "Adressen måste börja med https:// eller webcal://" }
  if (u.username || u.password || (u.port && u.port !== "443")) return { ok: false, error: "Adressen stöds inte" }
  const provider = providerOf(u.hostname)
  if (!provider) return { ok: false, error: "Bara Google Kalender, Outlook och iCloud stöds än så länge" }
  u.hash = ""
  return { ok: true, url: u.toString(), provider }
}

/** Visa bara tjänsten och början av adressen – resten är hemligt. */
export const maskCalendarUrl = (url: string) => {
  try {
    const u = new URL(url)
    return `${u.hostname}/…${u.pathname.slice(-6)}`
  } catch {
    return "okänd adress"
  }
}

export type BusyEvent = { start: string; end: string; allDay: boolean; title: string }
