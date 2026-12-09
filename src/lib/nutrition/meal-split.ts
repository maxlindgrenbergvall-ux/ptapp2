/**
 * v89: uppskattat kaloriintag per måltid utifrån dagsmålet och målbilden.
 * Fördelningen är en tumregel (inte en ordination):
 *   – Viktnedgång: mättande lunch och middag, mindre mellanmål.
 *   – Muskelmassa: fler tillfällen – större mellanmål (protein över dagen).
 *   – Kondition: mer energi tidigt på dagen inför träningen.
 *   – Övrigt: en jämn fördelning.
 */
import { planMode } from "@/lib/goals/metabolism"
import type { GoalKey, MacroTargets, MealType } from "@/types/domain"

export type MealSplit = Record<MealType, number>

export const MEAL_SPLITS: Record<"cut" | "bulk" | "endurance" | "balanced", MealSplit> = {
  cut: { breakfast: 0.25, lunch: 0.32, dinner: 0.33, snack: 0.1 },
  bulk: { breakfast: 0.25, lunch: 0.27, dinner: 0.28, snack: 0.2 },
  endurance: { breakfast: 0.3, lunch: 0.3, dinner: 0.25, snack: 0.15 },
  balanced: { breakfast: 0.25, lunch: 0.3, dinner: 0.3, snack: 0.15 },
}

export function mealSplitFor(goals: GoalKey[] | undefined): { key: keyof typeof MEAL_SPLITS; split: MealSplit } {
  const g = goals ?? []
  const mode = planMode(g.length ? g : ["health"])
  const key = mode === "cut" || mode === "recomp" ? "cut" : mode === "bulk" ? "bulk" : g.includes("endurance") ? "endurance" : "balanced"
  return { key, split: MEAL_SPLITS[key] }
}

export interface MealEstimate {
  kcal: number
  protein: number
}

/** Uppskattat intag per måltid (kcal avrundat till 10, protein till hela gram). */
export function mealEstimates(targets: Pick<MacroTargets, "kcal" | "protein"> | undefined, goals: GoalKey[] | undefined): Record<MealType, MealEstimate> | null {
  if (!targets || !(targets.kcal > 0)) return null
  const { split } = mealSplitFor(goals)
  const out = {} as Record<MealType, MealEstimate>
  for (const m of Object.keys(split) as MealType[]) {
    out[m] = { kcal: Math.round((targets.kcal * split[m]) / 10) * 10, protein: Math.round((targets.protein ?? 0) * split[m]) }
  }
  return out
}

export const SPLIT_LABEL: Record<keyof typeof MEAL_SPLITS, string> = {
  cut: "viktnedgång: mättande lunch och middag",
  bulk: "muskelmassa: större mellanmål",
  endurance: "kondition: mer energi tidigt",
  balanced: "jämnt över dagen",
}
