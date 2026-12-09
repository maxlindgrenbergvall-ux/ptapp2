/**
 * Budget 2027 (v87) – rena funktioner för budgetmätaren i CRM:et.
 *
 * Mål: 370 000 kr i intäkter exkl. moms under 2027. Intäkterna växer längs en
 * S-kurva (långsam start, snabbast under hösten) – samma kurva som prognosen.
 *
 * Kostnadstak: 333 000 kr (90 % av målet → minst 37 000 kr kvar om målet nås).
 * Taket per månad = grundkostnader 15 000 kr + 41 % av månadens intäktsmål,
 * så att marknadsföring och sälj växer i takt med intäkterna ("i mån av
 * kapital") i stället för att bränna lika mycket varje månad. Det sänker
 * kassabehovet från ~121 000 kr (jämn kostnad) till ~63 000 kr.
 *
 * Intäkter = Coaviras del exkl. moms ur revenue_events (serviceavgifter, Plus,
 * Boost; efter Apples/Googles avgift). Kostnader = det som loggas i crm_costs
 * (belopp exkl. moms).
 */

export const BUDGET_YEAR = 2027
export const REVENUE_TARGET = 370_000
export const COST_CAP = 333_000
/** Fasta grundkostnader per månad (verktyg, drift, redovisning, försäkring …). */
export const FIXED_MONTHLY = 15_000

/** Intäktsmål per månad (jan–dec), summa 370 000 kr. */
export const REVENUE_TARGETS = [700, 1_900, 4_000, 7_300, 12_300, 19_700, 29_300, 40_400, 51_500, 61_100, 68_400, 73_400] as const
/** Kostnadstak per månad (jan–dec), summa 333 000 kr. */
export const COST_CAPS = [15_300, 15_800, 16_700, 18_000, 20_100, 23_100, 27_100, 31_700, 36_300, 40_300, 43_300, 45_300] as const
/** Största underskottet under året om taket följs och målet nås (juni). */
export const CASH_NEED = 63_100

export const COST_CATEGORIES = ["fixed", "marketing", "sales", "other"] as const
export type CostCategory = (typeof COST_CATEGORIES)[number]
export const COST_CATEGORY_LABEL: Record<CostCategory, string> = {
  fixed: "Grundkostnader",
  marketing: "Marknadsföring",
  sales: "Sälj & resor",
  other: "Övrigt",
}
export const COST_CATEGORY_HINT: Record<CostCategory, string> = {
  fixed: "Verktyg, drift, redovisning, försäkring",
  marketing: "Annonser och kampanjer mot klienter",
  sales: "PT-möten, resor, material",
  other: "Allt annat",
}

export const MONTHS = ["januari", "februari", "mars", "april", "maj", "juni", "juli", "augusti", "september", "oktober", "november", "december"] as const

export type Cost = { id: string; spentOn: string; category: CostCategory; amountSek: number; note: string | null; createdAt: string }
export type BudgetMonth = { month: number; revenue: number; costs: number }
export type BudgetData = { year: number; months: BudgetMonth[]; costs: Cost[] }

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0)

/** Svensk kalenderdag för ett ögonblick. */
function stockholm(now: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Stockholm", year: "numeric", month: "2-digit", day: "2-digit" })
      .formatToParts(now)
      .map((x) => [x.type, x.value])
  )
  return { year: Number(p.year), month: Number(p.month), day: Number(p.day) }
}

export type Level = "good" | "warn" | "bad"

export type BudgetView = {
  phase: "before" | "during" | "after"
  /** Månaden som visas (1–12). */
  month: number
  monthLabel: string
  revenue: number
  revenueTarget: number
  /** Där intäkterna borde vara i dag (målet × andel av månaden som gått). */
  revenuePace: number
  revenueLevel: Level
  costs: number
  costCap: number
  costLevel: Level
  ytd: { revenue: number; target: number; costs: number; cap: number; result: number; planResult: number }
}

/** Det mätaren visar: innevarande månad 2027 (före året: januari, efter: december). */
export function budgetView(months: BudgetMonth[], now: Date, year = BUDGET_YEAR): BudgetView {
  const t = stockholm(now)
  const phase = t.year < year ? "before" : t.year > year ? "after" : "during"
  const month = phase === "before" ? 1 : phase === "after" ? 12 : t.month
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const elapsed = phase === "before" ? 0 : phase === "after" ? 1 : t.day / daysInMonth
  const at = (m: number) => months.find((x) => x.month === m) ?? { month: m, revenue: 0, costs: 0 }
  const cur = at(month)
  const revenueTarget = REVENUE_TARGETS[month - 1]
  const costCap = COST_CAPS[month - 1]
  const revenuePace = Math.round(revenueTarget * elapsed)
  // Före året finns inget att ligga efter med.
  const revenueLevel: Level = phase === "before" || cur.revenue >= revenuePace ? "good" : cur.revenue >= revenuePace * 0.7 ? "warn" : "bad"
  const costLevel: Level = cur.costs > costCap ? "bad" : cur.costs > costCap * 0.85 ? "warn" : "good"
  const done = phase === "before" ? 0 : month
  const upto = (m: number) => (x: BudgetMonth) => x.month <= m
  const revenueYtd = sum(months.filter(upto(done)).map((x) => x.revenue))
  const costsYtd = sum(months.filter(upto(done)).map((x) => x.costs))
  const target = sum(REVENUE_TARGETS.slice(0, done))
  const cap = sum(COST_CAPS.slice(0, done))
  return {
    phase,
    month,
    monthLabel: MONTHS[month - 1],
    revenue: Math.round(cur.revenue),
    revenueTarget,
    revenuePace,
    revenueLevel,
    costs: Math.round(cur.costs),
    costCap,
    costLevel,
    ytd: { revenue: Math.round(revenueYtd), target, costs: Math.round(costsYtd), cap, result: Math.round(revenueYtd - costsYtd), planResult: target - cap },
  }
}

/** Planens rader för dialogen: mål, tak och planerat resultat ackumulerat. */
export function budgetPlan() {
  let acc = 0
  return REVENUE_TARGETS.map((target, i) => {
    acc += target - COST_CAPS[i]
    return { month: i + 1, label: MONTHS[i], target, cap: COST_CAPS[i], fixed: FIXED_MONTHLY, variable: COST_CAPS[i] - FIXED_MONTHLY, accumulated: acc }
  })
}

/** "12 300 kr" (mellanslag som tusentalsavgränsare, inga decimaler). */
export const kr = (n: number) => `${Math.round(n).toLocaleString("sv-SE").replace(/ /g, " ")} kr`

/** Andel 0–1 för en mätare (klämd). */
export const ratio = (value: number, of: number) => (of > 0 ? Math.max(0, Math.min(1, value / of)) : 0)
