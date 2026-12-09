// Enhetstest: budgetmätaren (v87) – planens summor och vad mätaren visar.
//   npx tsx --tsconfig tsconfig.json e2e/budget.unit.ts
import { budgetPlan, budgetView, COST_CAP, COST_CAPS, EQUITY_FLOOR, FIXED_MONTHLY, kr, MAX_DEFICIT, SHARE_CAPITAL, VARIABLE_SHARE, REVENUE_TARGET, REVENUE_TARGETS, type BudgetMonth } from "@/lib/crm/budget"
import { missingMigration } from "@/lib/crm/migrations"

let failed = 0
const check = (c: boolean, m: string) => (console.log(c ? "ok  " : "FAIL", m), c || failed++)
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0)

check(sum(REVENUE_TARGETS) === REVENUE_TARGET, "intäktsmålen summerar till 370 000")
check(sum(COST_CAPS) === COST_CAP, "kostnadstaken summerar till 289 100")
check(COST_CAPS.every((c, i) => c === Math.round((FIXED_MONTHLY + VARIABLE_SHARE * REVENUE_TARGETS[i]) / 100) * 100), "tak = 2 500 + 70 % av målet")
check(REVENUE_TARGETS.every((t, i) => i === 0 || t > REVENUE_TARGETS[i - 1]), "intäktsmålen växer varje månad")
const steps = REVENUE_TARGETS.slice(1).map((t, i) => t - REVENUE_TARGETS[i])
check(steps.indexOf(Math.max(...steps)) > 3 && steps.at(-1)! < Math.max(...steps), "tillväxten är icke-linjär (S-kurva)")
check(COST_CAPS.every((c) => c >= FIXED_MONTHLY), "varje tak täcker grundkostnaderna")
const plan = budgetPlan()
const worst = Math.min(...plan.map((m) => m.accumulated))
check(-worst === MAX_DEFICIT && plan.find((m) => m.accumulated === worst)!.month === 4, "största underskottet 5 800 kr i april")
check(SHARE_CAPITAL - MAX_DEFICIT > EQUITY_FLOOR + 5_000, "planen klarar sig på aktiekapitalet med marginal till kontrollbalansräkning")
check(EQUITY_FLOOR === 12_500, "gränsen är hälften av aktiekapitalet")
check(plan.at(-1)!.accumulated === REVENUE_TARGET - COST_CAP && COST_CAP === 289_100, "planerat resultat +80 900")
check(kr(12300) === "12\u00a0300\u00a0kr", "kr() formaterar med hårda mellanslag")

const months = (rev: number[], cost: number[]): BudgetMonth[] => Array.from({ length: 12 }, (_, i) => ({ month: i + 1, revenue: rev[i] ?? 0, costs: cost[i] ?? 0 }))
const before = budgetView(months([], [2500]), new Date("2026-12-09T12:00:00Z"))
check(before.phase === "before" && before.month === 1 && before.revenueLevel === "good", "före året: januari, inget att ligga efter med")
check(before.costs === 2500 && before.costCap === 3_000 && before.costLevel === "good", "före året: januarikostnaderna mot taket")
check(before.equity === 22_500 && before.equityLevel === "good", "före året: inlagda kostnader dras av kapitalet")
check(before.ytd.target === 0 && before.ytd.result === 0, "före året: inget hittills i år")

// 15 juni: halva junimålet (19 700) = 9 850
const mid = budgetView(months([700, 1900, 4000, 7300, 12300, 9000], [3000, 3800, 5300, 7600, 11100, 15000]), new Date("2027-06-15T10:00:00Z"))
check(mid.phase === "during" && mid.month === 6 && mid.revenuePace === 9850, "juni: takten är halva månadsmålet")
check(mid.revenueLevel === "warn", "juni: 9 000 av 9 850 i takt → varning")
check(mid.costLevel === "warn", "juni: 15 000 av 16 300 i tak → varning")
check(mid.ytd.target === 45_900 && mid.ytd.costs === 45_800, "juni: hittills i år summerar jan–jun")
check(mid.equity === 25_000 + 35_200 - 45_800 && mid.equityLevel === "warn", "eget kapital 14 400 kr → gult")
const behind = budgetView(months([0, 0, 0, 0, 0, 2000], [3000, 3000, 3000, 3000, 3000, 20000]), new Date("2027-06-15T10:00:00Z"))
check(behind.revenueLevel === "bad" && behind.costLevel === "bad", "långt efter och över taket → rött")
check(behind.equity === -8_000 && behind.equityLevel === "bad", "under 12 500 kr eget kapital → rött (kontrollbalansräkning)")
// Nyårsnatt i Stockholm: 2026-12-31T23:30Z är redan 1 januari 2027
check(budgetView(months([], []), new Date("2026-12-31T23:30:00Z")).phase === "during", "svensk tid avgör vilken månad det är")
check(budgetView(months([], []), new Date("2028-02-01T12:00:00Z")).month === 12, "efter året: december")

check(missingMigration(`relation "public.crm_costs" does not exist`)?.file === "20261209000000_v87_budget.sql", "saknad crm_costs → v87")
check(missingMigration(`Could not find the function public.crm_budget_months(p_year) in the schema cache`)?.file === "20261209000000_v87_budget.sql", "saknad RPC → v87")

console.log(failed ? `\n${failed} fel` : "\nBUDGETTESTET GODKÄNT")
process.exit(failed ? 1 : 0)
