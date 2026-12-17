"use client"

import { motion, useReducedMotion } from "framer-motion"
import { Plus, Utensils } from "lucide-react"
import Link from "next/link"

import { AnimatedNumber } from "@/components/motion"
import { MACROS, sumMacros } from "@/components/nutrition/macros"
import { myTrainers, nutritionPlansFor } from "@/lib/data/selectors"
import { useAppData } from "@/lib/data/store"
import { todayISO } from "@/lib/date"
import { hasNutritionAccess } from "@/lib/services/balance"
import { cn } from "@/lib/utils"
import type { ID } from "@/types/domain"

const SPRING = { type: "spring", stiffness: 160, damping: 24 } as const

/**
 * v94: kostcirkeln på startsidan – samma uttryck som på landningssidan: en ring
 * med dagens kalorier mot målet och Protein, Kolhydrater och Fett som staplar.
 * Ett tryck öppnar Kost. Räknar som Dagens kost: avbockade måltider i det
 * aktiva kostschemat plus egna livsmedel.
 */
export function NutritionRingCard({ clientId }: { clientId: ID }) {
  const { data } = useAppData()
  const reduce = useReducedMotion()
  const date = todayISO()
  const trainers = myTrainers(data, clientId).filter((t) => hasNutritionAccess(data, t.id, clientId))
  const { current, all } = nutritionPlansFor(data, clientId)
  const plan = trainers.length && current && all.some((p) => p.id === current.id && trainers.some((t) => t.id === p.trainerId)) ? current : undefined
  const checked = new Set(data.mealChecks.filter((m) => m.clientId === clientId && m.date === date).map((m) => m.mealId))
  const extras = data.foodEntries.filter((e) => e.clientId === clientId && e.date === date)
  const eaten = sumMacros([...(plan?.meals ?? []).filter((m) => checked.has(m.id)).flatMap((m) => m.items), ...extras])
  const targets = plan?.targets ?? data.goalProfiles.find((g) => g.clientId === clientId)?.targets
  const kcalPct = targets?.kcal ? Math.min(1, eaten.kcal / targets.kcal) : 0
  const left = targets?.kcal ? Math.max(0, Math.round(targets.kcal - eaten.kcal)) : null

  return (
    <section className="rounded-3xl border border-border/70 bg-card p-4 shadow-card sm:p-5" aria-labelledby="nutrition-ring-title" data-testid="nutrition-shortcut" data-date={date}>
      <div className="flex items-center justify-between gap-2">
        <h2 id="nutrition-ring-title" className="flex items-center gap-2 font-semibold">
          <Utensils className="size-4 text-primary" aria-hidden /> Dagens kost
        </h2>
        <Link
          href="/klient/kost"
          className="inline-flex h-9 items-center gap-1 rounded-full bg-primary px-3.5 text-sm font-medium text-primary-foreground transition-[background-color,scale] hover:bg-primary/90 active:scale-[0.96]"
          data-testid="nutrition-log"
        >
          <Plus className="size-4" aria-hidden /> Logga
        </Link>
      </div>
      <Link
        href="/klient/kost"
        className="mt-3 flex items-center gap-4 rounded-2xl border border-border/50 bg-gradient-to-br from-primary/[0.08] to-transparent p-3.5 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {/* Allt i kortet är grafik (aria-hidden); skärmläsaren får samma sak som text i stället. */}
        <span className="sr-only">
          Dagens kost: {Math.round(eaten.kcal)}
          {targets?.kcal ? ` av ${targets.kcal} kcal` : " kcal"}
          {MACROS.map((m) => `, ${m.label.toLowerCase()} ${Math.round(eaten[m.key])}${targets?.[m.key] ? ` av ${Math.round(targets[m.key])}` : ""} g`).join("")}. Öppna Kost.
        </span>
        <div aria-hidden className="relative grid size-24 shrink-0 place-items-center" data-testid="kcal-ring" data-pct={Math.round(kcalPct * 100)}>
          <svg viewBox="0 0 100 100" aria-hidden className="absolute inset-0 -rotate-90">
            <circle cx="50" cy="50" r="42" fill="none" strokeWidth="8" className="stroke-foreground/10" />
            <motion.circle
              cx="50"
              cy="50"
              r="42"
              fill="none"
              strokeWidth="8"
              strokeLinecap="round"
              className="stroke-brand"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: kcalPct, opacity: kcalPct > 0 ? 1 : 0 }}
              transition={reduce ? { duration: 0 } : SPRING}
            />
          </svg>
          <div className="relative text-center leading-none">
            <AnimatedNumber value={eaten.kcal} className="text-xl font-bold tabular" />
            <p className="mt-1 text-[10px] text-muted-foreground">{left !== null ? `${left.toLocaleString("sv-SE")} kvar` : "kcal"}</p>
          </div>
        </div>
        <div className="min-w-0 flex-1 space-y-2.5" aria-hidden>
          {MACROS.map((m) => {
            const v = eaten[m.key]
            const target = targets?.[m.key]
            return (
              <div key={m.key} data-testid={`ring-macro-${m.key}`}>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className={cn("size-2 shrink-0 rounded-full", m.dot)} />
                    <span className="truncate">{m.label}</span>
                  </span>
                  <span className="shrink-0 tabular">
                    <span className="font-semibold">{Math.round(v)}</span>
                    <span className="text-muted-foreground">{target ? ` / ${Math.round(target)} g` : " g"}</span>
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-foreground/10">
                  <motion.div
                    className={cn("h-full origin-left rounded-full", m.dot)}
                    initial={{ scaleX: 0 }}
                    animate={{ scaleX: target ? Math.min(1, v / target) : v > 0 ? 1 : 0 }}
                    transition={reduce ? { duration: 0 } : SPRING}
                  />
                </div>
              </div>
            )
          })}
        </div>
      </Link>
    </section>
  )
}
