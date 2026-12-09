// Enhetstest för kalorier per måltid (v89, src/lib/nutrition/meal-split.ts).
//   npx tsx --tsconfig tsconfig.json e2e/meal-split.unit.ts
import { MEAL_SPLITS, mealEstimates, mealSplitFor } from "@/lib/nutrition/meal-split"

let failed = 0
const check = (cond: boolean, msg: string) => {
  console.log(cond ? "ok  " : "FAIL", msg)
  if (!cond) failed++
}
for (const [k, s] of Object.entries(MEAL_SPLITS)) check(Math.abs(Object.values(s).reduce((a, b) => a + b, 0) - 1) < 1e-9, `${k}: andelarna summerar till 100 %`)
check(mealSplitFor(["weight_loss"]).key === "cut" && mealSplitFor(["weight_loss", "muscle_gain"]).key === "cut", "viktnedgång (och rekomp) → mättande huvudmål")
check(mealSplitFor(["muscle_gain"]).key === "bulk" && mealSplitFor(["endurance"]).key === "endurance" && mealSplitFor([]).key === "balanced", "muskelmassa, kondition och övrigt")
const cut = mealEstimates({ kcal: 1800, protein: 140 }, ["weight_loss"])!
check(cut.breakfast.kcal === 450 && cut.lunch.kcal === 580 && cut.dinner.kcal === 590 && cut.snack.kcal === 180, `1 800 kcal vid viktnedgång: ${JSON.stringify(Object.values(cut).map((m) => m.kcal))}`)
const sum = Object.values(cut).reduce((a, m) => a + m.kcal, 0)
check(Math.abs(sum - 1800) <= 20, `summan ≈ dagsmålet (${sum})`)
check(cut.dinner.protein === 46, `protein per måltid (${cut.dinner.protein} g till middag)`)
const bulk = mealEstimates({ kcal: 3000, protein: 160 }, ["muscle_gain"])!
check(bulk.snack.kcal === 600, `muskelmassa: större mellanmål (${bulk.snack.kcal} kcal)`)
check(mealEstimates(undefined, ["weight_loss"]) === null && mealEstimates({ kcal: 0, protein: 0 }, []) === null, "inget dagsmål → ingen uppskattning")
if (failed) {
  console.log(`\n${failed} FEL`)
  process.exit(1)
}
console.log("\nMÅLTIDSFÖRDELNING GODKÄND")
