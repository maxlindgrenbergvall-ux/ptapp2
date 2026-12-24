import { z } from "zod"

/** Väntelistan (v100): delas av formuläret och servern. */
export const WAITLIST_PATH = "/vantelista"

const EMAIL_ERROR = "Skriv en giltig e-postadress"
/** Gemener, och börjar med bokstav eller siffra (samma regel som databasen). */
export const waitlistEmail = z.string().trim().toLowerCase().max(254, EMAIL_ERROR).pipe(z.email(EMAIL_ERROR).regex(/^[a-z0-9]/, EMAIL_ERROR))

const short = z.string().trim().max(100).optional().catch(undefined)
export const waitlistBody = z.object({
  email: waitlistEmail,
  /** Osynligt fält som bara robotar fyller i. */
  website: z.string().max(500).optional(),
  referrer: z.string().max(1000).optional().catch(undefined),
  utm_source: short,
  utm_medium: short,
  utm_campaign: short,
})

export type WaitlistRow = {
  id: string
  email: string
  utm_source: string | null
  utm_medium: string | null
  utm_campaign: string | null
  referrer: string | null
  created_at: string
  claimed_at: string | null
}

/** Var kom personen ifrån? Kampanjtaggen först, annars sajten som länkade. */
export function sourceLabel(row: Pick<WaitlistRow, "utm_source" | "referrer">): string {
  const s = (row.utm_source || row.referrer || "").toLowerCase()
  if (!s) return "Direkt"
  if (/instagram|^ig$/.test(s)) return "Instagram"
  if (/facebook|^fb$/.test(s)) return "Facebook"
  if (/tiktok/.test(s)) return "TikTok"
  if (s === "tips") return "Tips från en vän"
  if (/google/.test(s)) return "Google"
  return row.utm_source || row.referrer || "Direkt"
}

/** Kalkylprogram tolkar celler som börjar med = + - @ som formler – kampanjtaggar kan skrivas av vem som helst. */
export const safeCell = (v: string | null) => (v && /^[=+\-@\t\r]/.test(v) ? `'${v}` : (v ?? ""))
