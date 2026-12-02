/**
 * Slackbottarnas schema (v85) – rena funktioner, all tid i Europe/Stockholm.
 *
 * Mötesboten postar inte längre varje enskilt möte. I stället tre rapporter:
 *   - Morgonrapport:  vardagar kl. MORNING_REPORT_HOUR (07)  – dagens möten
 *   - Söndagsrapport: söndagar kl. SUNDAY_REPORT_HOUR (18)   – veckan som gått + kommande vecka
 *   - Veckoanalys:    fredagar kl. FRIDAY_REPORT_HOUR (20)   – genomförda möten + pipelinen
 * Dev Helper skickar "Patch Notes" (samlade händelser) på
 *   PATCHNOTES_WEEKDAY (5 = fredag, "off" = bara /patchnotes) kl. PATCHNOTES_HOUR (16).
 * Varje rapport skickas högst en gång per dag (dedupe_key i slack_outbox).
 * Tick-rutten körs var 10:e minut; en försenad körning postar fortfarande
 * inom REPORT_WINDOW_HOURS efter utsatt tid, men inte senare.
 */

const TZ = "Europe/Stockholm"
export const REPORT_WINDOW_HOURS = 3

/** Svensk kalenderdag (YYYY-MM-DD), veckodag (0 = sön) och klockslag. */
export function stockholmParts(d: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false, weekday: "short" })
      .formatToParts(d)
      .map((p) => [p.type, p.value])
  )
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday)
  return { date: `${parts.year}-${parts.month}-${parts.day}`, weekday, hour: Number(parts.hour) % 24, minute: Number(parts.minute), second: Number(parts.second) }
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
export const isIsoDate = (s: unknown): s is string => typeof s === "string" && DATE_RE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))

/** YYYY-MM-DD + n dagar (kalenderdagar, oberoende av sommartid). */
export function addDays(date: string, n: number): string {
  const [, y, m, d] = DATE_RE.exec(date)!
  return new Date(Date.UTC(Number(y), Number(m) - 1, Number(d) + n)).toISOString().slice(0, 10)
}

/** Klockslaget 00:00 svensk tid den dagen, som en riktig tidpunkt (hanterar sommartid). */
export function stockholmMidnight(date: string): Date {
  const [, y, m, d] = DATE_RE.exec(date)!
  const target = Date.UTC(Number(y), Number(m) - 1, Number(d))
  // Förskjutningen (lokal tid − UTC) vid en tidpunkt.
  const offset = (t: number) => {
    const p = stockholmParts(new Date(t))
    return Date.parse(`${p.date}T${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}:${String(p.second).padStart(2, "0")}Z`) - t
  }
  let t = target - offset(target)
  t = target - offset(t)
  return new Date(t)
}

/** Måndagen i den vecka (mån–sön) som dagen tillhör. */
export function mondayOf(date: string): string {
  const [, y, m, d] = DATE_RE.exec(date)!
  const weekday = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d))).getUTCDay()
  return addDays(date, -((weekday + 6) % 7))
}

/** ISO-veckonummer för en dag. */
export function isoWeek(date: string): number {
  const [, y, m, d] = DATE_RE.exec(date)!
  const t = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)))
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7))
  const yearStart = Date.UTC(t.getUTCFullYear(), 0, 1)
  return Math.ceil(((t.getTime() - yearStart) / 86_400_000 + 1) / 7)
}

export type ReportKind = "morning" | "sunday" | "friday" | "patchnotes"
export const REPORT_KINDS: ReportKind[] = ["morning", "sunday", "friday", "patchnotes"]

export type ReportConfig = {
  morningHour: number
  sundayHour: number
  fridayHour: number
  /** 0–6 (0 = sön) eller null = inga schemalagda patch notes. */
  patchnotesWeekday: number | null
  patchnotesHour: number
}

const hour = (raw: string | undefined, fallback: number) => {
  const n = Number(raw?.trim())
  return raw?.trim() && Number.isInteger(n) && n >= 0 && n <= 23 ? n : fallback
}

export function reportConfig(env: Record<string, string | undefined> = process.env): ReportConfig {
  const wd = env.PATCHNOTES_WEEKDAY?.trim().toLowerCase()
  const wdNum = Number(wd)
  return {
    morningHour: hour(env.MORNING_REPORT_HOUR, 7),
    sundayHour: hour(env.SUNDAY_REPORT_HOUR, 18),
    fridayHour: hour(env.FRIDAY_REPORT_HOUR, 20),
    patchnotesWeekday: wd === "off" || wd === "none" ? null : wd && Number.isInteger(wdNum) && wdNum >= 0 && wdNum <= 6 ? wdNum : 5,
    patchnotesHour: hour(env.PATCHNOTES_HOUR, 16),
  }
}

export type DueReport = { kind: ReportKind; bot: "meetings" | "dev"; key: string; date: string }

/** Vilka rapporter ska ut vid den här körningen? (Om de redan skickats avgör kön.) */
export function dueReports(now: Date, cfg: ReportConfig): DueReport[] {
  const t = stockholmParts(now)
  const inWindow = (h: number) => t.hour >= h && t.hour < h + REPORT_WINDOW_HOURS
  const out: DueReport[] = []
  if (t.weekday >= 1 && t.weekday <= 5 && inWindow(cfg.morningHour)) out.push({ kind: "morning", bot: "meetings", key: `report:morning:${t.date}`, date: t.date })
  if (t.weekday === 0 && inWindow(cfg.sundayHour)) out.push({ kind: "sunday", bot: "meetings", key: `report:sunday:${t.date}`, date: t.date })
  if (t.weekday === 5 && inWindow(cfg.fridayHour)) out.push({ kind: "friday", bot: "meetings", key: `report:friday:${t.date}`, date: t.date })
  if (cfg.patchnotesWeekday !== null && t.weekday === cfg.patchnotesWeekday && inWindow(cfg.patchnotesHour))
    out.push({ kind: "patchnotes", bot: "dev", key: `report:patchnotes:${t.date}`, date: t.date })
  return out
}

/** Tidsintervallen en rapport behöver (för att hämta möten en gång). */
export function reportRanges(kind: ReportKind, date: string, now: Date): { from: Date; to: Date }[] {
  switch (kind) {
    case "morning":
      return [{ from: stockholmMidnight(date), to: stockholmMidnight(addDays(date, 1)) }]
    case "sunday": {
      // Veckan som gått (mån–nu) och kommande vecka (mån–sön).
      const thisMonday = mondayOf(date)
      const nextMonday = addDays(thisMonday, 7)
      return [
        { from: stockholmMidnight(thisMonday), to: now },
        { from: stockholmMidnight(nextMonday), to: stockholmMidnight(addDays(nextMonday, 7)) },
      ]
    }
    case "friday":
      return [{ from: stockholmMidnight(mondayOf(date)), to: now }]
    case "patchnotes":
      return []
  }
}
