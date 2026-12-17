"use client"

import { Check, ChevronRight } from "lucide-react"
import Link from "next/link"

import { useAppData } from "@/lib/data/store"
import { onboardingDone, onboardingSteps } from "@/lib/onboarding-steps"
import { cn } from "@/lib/utils"

/**
 * "Kom igång" (v96): tre steg för en ny klient överst på startsidan – mål,
 * upplägg, första passet. Stegen bockas av av sig själva och kortet försvinner
 * när allt är gjort. Nästa steg är framhävt; de andra är lugna rader.
 */
export function OnboardingCard() {
  const { data, me } = useAppData()
  const steps = onboardingSteps(data, me.id)
  if (onboardingDone(steps)) return null
  const doneCount = steps.filter((s) => s.done).length
  const nextKey = steps.find((s) => !s.done)?.key

  return (
    <section aria-labelledby="onboarding-title" className="rounded-3xl border border-primary/30 bg-primary/5 p-4" data-testid="onboarding-card" data-done={doneCount}>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 id="onboarding-title" className="font-semibold">
          Kom igång
        </h2>
        <span className="text-xs font-medium text-muted-foreground tabular-nums">{doneCount} av 3 klara</span>
      </div>
      <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-primary/15" aria-hidden>
        <div className="h-full rounded-full bg-primary transition-[width] duration-500 ease-out" style={{ width: `${(doneCount / 3) * 100}%` }} />
      </div>
      <ol className="space-y-1">
        {steps.map((s, i) => {
          const isNext = s.key === nextKey
          const body = (
            <>
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                  s.done ? "bg-primary text-primary-foreground" : isNext ? "border-2 border-primary text-primary" : "border border-border text-muted-foreground"
                )}
                aria-hidden
              >
                {s.done ? <Check className="size-4" strokeWidth={3} /> : i + 1}
              </span>
              <span className="min-w-0 flex-1">
                <span className={cn("block text-sm font-medium", s.done && "text-muted-foreground line-through decoration-muted-foreground/50")}>{s.title}</span>
                {isNext && <span className="block text-xs text-muted-foreground">{s.hint}</span>}
              </span>
              {!s.done && <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />}
              <span className="sr-only">{s.done ? " – klart" : isNext ? " – nästa steg" : ""}</span>
            </>
          )
          return (
            <li key={s.key} data-step={s.key} data-state={s.done ? "done" : isNext ? "next" : "todo"}>
              {s.done ? (
                <div className="flex min-h-11 items-center gap-3 rounded-xl px-2 py-1.5">{body}</div>
              ) : (
                <Link
                  href={s.href}
                  className={cn("flex min-h-11 items-center gap-3 rounded-xl px-2 py-1.5 transition-colors hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none", isNext && "bg-background/60")}
                >
                  {body}
                </Link>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}
