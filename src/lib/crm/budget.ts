/**
 * Budget 2027 (v87) – rena funktioner för budgetmätaren i CRM:et.
 *
 * Mål: 370 000 kr i intäkter exkl. moms under 2027. Intäkterna växer längs en
 * S-kurva (långsam start, snabbast under hösten) – samma kurva som prognosen.
 *
 * Bolaget har bara aktiekapitalet (25 000 kr) – inget lån, ingen extern
 * finansiering, inga löneuttag. Budgeten är därför självfinansierande:
 * kostnadstaket per månad = grundkostnader 2 500 kr + 70 % av månadens
 * intäktsmål. Marknadsföring och sälj betalas alltså av intäkterna. Följs planen
 * är det största underskottet 5 800 kr (april), så det egna kapitalet håller
 * sig över 19 000 kr – med marginal till gränsen för kontrollbalansräkning
 * (hälften av aktiekapitalet, 12 500 kr, ABL 25 kap.). Året: kostnader högst
 * 289 100 kr, resultat +80 900 kr som stannar i bolaget.
 *
 * Intäkter = Coaviras del exkl. moms ur revenue_events (serviceavgifter, Plus,
 * Boost; efter Apples/Googles avgift). Kostnader = det som loggas i crm_costs
 * (belopp exkl. moms).
 */

export const BUDGET_YEAR = 2027
export const REVENUE_TARGET = 370_000
export const COST_CAP = 289_100
/** Fasta grundkostnader per månad (drift, verktyg, Apple/Google-konton, bokföring, bank). Inga löner. */
export const FIXED_MONTHLY = 2_500
/** Andel av månadens intäktsmål som får gå till marknadsföring, sälj och övrigt. */
export const VARIABLE_SHARE = 0.7
/** Registrerat aktiekapital – bolagets enda kapital vid årets start. */
export const SHARE_CAPITAL = 25_000
/** Under hälften av aktiekapitalet ska en kontrollbalansräkning upprättas (ABL 25 kap. 13 §). */
export const EQUITY_FLOOR = SHARE_CAPITAL / 2

/** Intäktsmål per månad (jan–dec), summa 370 000 kr. */
export const REVENUE_TARGETS = [700, 1_900, 4_000, 7_300, 12_300, 19_700, 29_300, 40_400, 51_500, 61_100, 68_400, 73_400] as const
/** Kostnadstak per månad (jan–dec) = 2 500 + 70 % av målet, avrundat till hundratal. Summa 289 100 kr. */
export const COST_CAPS = [3_000, 3_800, 5_300, 7_600, 11_100, 16_300, 23_000, 30_800, 38_600, 45_300, 50_400, 53_900] as const
/** Största underskottet under året om taket följs och målet nås (april). */
export const MAX_DEFICIT = 5_800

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
  /** Eget kapital = aktiekapitalet + resultatet hittills i år (inkl. innevarande månad). */
  equity: number
  equityLevel: Level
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
  // Före året: kostnader som redan loggats för januari dras också av kapitalet.
  const equity = Math.round(SHARE_CAPITAL + revenueYtd - costsYtd + (phase === "before" ? cur.revenue - cur.costs : 0))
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
    equity,
    // Rött under gränsen för kontrollbalansräkning, gult på väg dit (under 3/4 av aktiekapitalet).
    equityLevel: equity < EQUITY_FLOOR ? "bad" : equity < SHARE_CAPITAL * 0.75 ? "warn" : "good",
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

/** "12 300 kr" med hårda mellanslag, så att beloppet aldrig bryts över två rader. */
export const kr = (n: number) => `${Math.round(n).toLocaleString("sv-SE").replace(/\s/g, "\u00a0")}\u00a0kr`

/** Andel 0–1 för en mätare (klämd). */
export const ratio = (value: number, of: number) => (of > 0 ? Math.max(0, Math.min(1, value / of)) : 0)
