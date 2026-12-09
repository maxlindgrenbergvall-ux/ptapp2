// Enhetstest: budgetmätaren (v87) – planens summor och vad mätaren visar.
//   npx tsx --tsconfig tsconfig.json e2e/budget.unit.ts
import { budgetPlan, budgetView, CASH_NEED, COST_CAP, COST_CAPS, FIXED_MONTHLY, kr, REVENUE_TARGET, REVENUE_TARGETS, type BudgetMonth } from "@/lib/crm/budget"
import { missingMigration } from "@/lib/crm/migrations"

let failed = 0
const check = (c: boolean, m: string) => (console.log(c ? "ok  " : "FAIL", m), c || failed++)
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0)

check(sum(REVENUE_TARGETS) === REVENUE_TARGET, "intäktsmålen summerar till 370 000")
check(sum(COST_CAPS) === COST_CAP, "kostnadstaken summerar till 333 000")
check(COST_CAP === REVENUE_TARGET * 0.9, "taket är 90 % av målet")
check(REVENUE_TARGETS.every((t, i) => i === 0 || t > REVENUE_TARGETS[i - 1]), "intäktsmålen växer varje månad")
const steps = REVENUE_TARGETS.slice(1).map((t, i) => t - REVENUE_TARGETS[i])
check(steps.indexOf(Math.max(...steps)) > 3 && steps.at(-1)! < Math.max(...steps), "tillväxten är icke-linjär (S-kurva)")
check(COST_CAPS.every((c) => c >= FIXED_MONTHLY), "varje tak täcker grundkostnaderna")
const plan = budgetPlan()
const worst = Math.min(...plan.map((m) => m.accumulated))
check(-worst === CASH_NEED && plan.find((m) => m.accumulated === worst)!.month === 6, "kassabehovet 63 100 kr nås i juni")
check(plan.at(-1)!.accumulated === REVENUE_TARGET - COST_CAP, "planerat resultat +37 000")
check(kr(12300) === "12 300 kr", "kr() formaterar med mellanslag")

const months = (rev: number[], cost: number[]): BudgetMonth[] => Array.from({ length: 12 }, (_, i) => ({ month: i + 1, revenue: rev[i] ?? 0, costs: cost[i] ?? 0 }))
const before = budgetView(months([], [9000]), new Date("2026-12-09T12:00:00Z"))
check(before.phase === "before" && before.month === 1 && before.revenueLevel === "good", "före året: januari, inget att ligga efter med")
check(before.costs === 9000 && before.costCap === 15_300 && before.costLevel === "good", "före året: januarikostnaderna mot taket")
check(before.ytd.target === 0 && before.ytd.result === 0, "före året: inget hittills i år")

// 15 juni: halva junimålet (19 700) = 9 850
const mid = budgetView(months([700, 1900, 4000, 7300, 12300, 9000], [15000, 15000, 15000, 15000, 15000, 22000]), new Date("2027-06-15T10:00:00Z"))
check(mid.phase === "during" && mid.month === 6 && mid.revenuePace === 9850, "juni: takten är halva månadsmålet")
check(mid.revenueLevel === "warn", "juni: 9 000 av 9 850 i takt → varning")
check(mid.costLevel === "warn", "juni: 22 000 av 23 100 i tak → varning")
check(mid.ytd.target === 45_900 && mid.ytd.costs === 97_000, "juni: hittills i år summerar jan–jun")
check(budgetView(months([0, 0, 0, 0, 0, 2000], [0, 0, 0, 0, 0, 30000]), new Date("2027-06-15T10:00:00Z")).revenueLevel === "bad", "långt efter → rött")
check(budgetView(months([0, 0, 0, 0, 0, 2000], [0, 0, 0, 0, 0, 30000]), new Date("2027-06-15T10:00:00Z")).costLevel === "bad", "över taket → rött")
// Nyårsnatt i Stockholm: 2026-12-31T23:30Z är redan 1 januari 2027
check(budgetView(months([], []), new Date("2026-12-31T23:30:00Z")).phase === "during", "svensk tid avgör vilken månad det är")
check(budgetView(months([], []), new Date("2028-02-01T12:00:00Z")).month === 12, "efter året: december")

check(missingMigration(`relation "public.crm_costs" does not exist`)?.file === "20261209000000_v87_budget.sql", "saknad crm_costs → v87")
check(missingMigration(`Could not find the function public.crm_budget_months(p_year) in the schema cache`)?.file === "20261209000000_v87_budget.sql", "saknad RPC → v87")

console.log(failed ? `\n${failed} fel` : "\nBUDGETTESTET GODKÄNT")
process.exit(failed ? 1 : 0)
