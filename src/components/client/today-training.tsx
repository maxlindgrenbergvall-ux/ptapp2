"use client"

import { openPass } from "@/lib/offline-pass"
import { CalendarRange, Check, Dumbbell, Moon, Play, Timer } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import { OwnWorkoutDialog } from "@/components/client/own-workout-dialog"
import { WorkoutDayCard } from "@/components/client/day-planner"
import { Button } from "@/components/ui/button"
import { nextSplitAction, todayTraining, weekProgress } from "@/lib/active-split"
import { exerciseName, workoutsFor } from "@/lib/data/selectors"
import { useAppData } from "@/lib/data/store"
import { todayISO } from "@/lib/date"
import { cn } from "@/lib/utils"

const BIG = "h-14 w-full rounded-2xl text-lg font-semibold shadow-float transition-[background-color,scale] duration-200 ease-[var(--ease-out-soft)] active:scale-[0.97]"

/**
 * v94: överst på startsidan – minimalistiskt. Med ett upplägg: dagens pass
 * ("Starta pass") eller vilodag. Utan upplägg: bara "Logga eget pass" och en
 * väg till uppläggen. Pass som PT:n lagt in idag visas under. Hyrox-klockan
 * nås med ett tryck härifrån.
 */
export function TodayTraining() {
  const { data, actions, me } = useAppData()
  const router = useRouter()
  const today = todayISO()
  const split = data.activeSplits.find((s) => s.clientId === me.id)
  const next = nextSplitAction(split, data.workouts)
  const state = todayTraining(split, data.workouts, today)
  const todays = workoutsFor(data, me.id).filter((w) => w.date === today && w.id !== split?.currentWorkoutId)
  const hyroxFan = (data.preferences?.trainingInterests ?? []).some((i) => i === "hyrox" || i === "hybrid")

  const start = () => {
    navigator.vibrate?.(10)
    const id = actions.startNextSplitWorkout()
    if (!id) return toast.error("Upplägget saknar övningar")
    openPass(router, id)
  }

  const extras = (
    <div className="flex items-center gap-x-3 text-[13px]">
      <Link href="/klient/schema" className="inline-flex h-8 items-center gap-1.5 font-medium whitespace-nowrap text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" data-testid="open-schedule">
        <CalendarRange className="size-4" aria-hidden /> Upplägg
      </Link>
      <Link
        href="/klient/hyrox"
        className={cn("inline-flex h-8 items-center gap-1.5 font-medium whitespace-nowrap underline-offset-4 hover:underline", hyroxFan ? "text-primary" : "text-muted-foreground hover:text-foreground")}
        data-testid="home-hyrox"
      >
        <Timer className="size-4" aria-hidden /> Hyrox-tid
      </Link>
    </div>
  )

  // ------------------------------------------------------ utan upplägg ---
  if (!split || next.kind === "none") {
    return (
      <section className="space-y-3" aria-labelledby="today-training-title" data-testid="today-training" data-state="none">
        <h2 id="today-training-title" className="flex items-center gap-2 font-semibold">
          <Dumbbell className="size-4" aria-hidden /> Dagens träning
        </h2>
        {todays.map((w) => (
          <WorkoutDayCard key={w.id} workout={w} clientId={me.id} />
        ))}
        <div className="space-y-3 rounded-3xl border border-border/70 bg-card p-4 shadow-card">
          <OwnWorkoutDialog className={cn(BIG, "border-0 bg-brand text-brand-foreground hover:bg-brand/90")} />
          {extras}
        </div>
      </section>
    )
  }

  // -------------------------------------------------------- med upplägg ---
  const open = next.kind === "open" ? data.workouts.find((w) => w.id === next.workoutId) : undefined
  const day = open ? undefined : split.days[next.dayIndex]
  const title = open ? open.name.split(": ").at(-1) : day!.name
  const names = (open ? open.exercises : day!.exercises).map((e) => exerciseName(data, e.exerciseId, me.id)).filter(Boolean)
  const week = weekProgress(split, data.workouts, today)
  const resting = state.kind !== "train"

  return (
    <section className="space-y-3" aria-labelledby="today-training-title" data-testid="today-training" data-state={state.kind}>
      <h2 id="today-training-title" className="flex items-center gap-2 font-semibold">
        <Dumbbell className="size-4" aria-hidden /> Dagens träning
      </h2>
      <div
        className={cn("space-y-3 rounded-3xl border p-4 shadow-card", resting ? "border-border/70 bg-card" : "border-primary/25 bg-gradient-to-br from-primary/[0.09] via-card to-card")}
        data-testid="next-workout-card"
      >
        {resting ? (
          <div className="flex items-center gap-3" data-testid="rest-day">
            <span className={cn("grid size-12 shrink-0 place-items-center rounded-2xl", state.kind === "done" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
              {state.kind === "done" ? <Check className="size-6" strokeWidth={3} aria-hidden /> : <Moon className="size-6" aria-hidden />}
            </span>
            <div className="min-w-0">
              <p className="text-xl font-bold tracking-tight">{state.kind === "done" ? "Dagens pass är klart" : "Vilodag idag"}</p>
              <p className="text-sm text-muted-foreground">
                {state.kind === "done" ? "Bra jobbat. Vila och ät ordentligt." : state.reason === "week_goal" ? "Veckans mål är nått – återhämtning är också träning." : "Återhämtning enligt ditt upplägg."}
              </p>
            </div>
          </div>
        ) : (
          <div className="min-w-0">
            <p className="text-xs font-medium tracking-wide text-primary uppercase">
              {open ? "Påbörjat pass" : "Pass idag"} · {split.short || split.name}
            </p>
            <p className="truncate text-2xl font-bold tracking-tight" data-testid="next-workout-day">
              {title}
            </p>
            <p className="line-clamp-1 text-sm text-muted-foreground">{names.join(" · ")}</p>
          </div>
        )}
        {resting ? (
          <Button variant="outline" className="h-11 w-full rounded-2xl" onClick={start} data-testid="next-workout">
            <Play className="size-4" /> Träna ändå: <span className="truncate" data-testid="next-workout-day">{title}</span>
          </Button>
        ) : (
          <Button size="lg" className={cn(BIG, "bg-brand text-brand-foreground hover:bg-brand/90")} onClick={start} data-testid="next-workout">
            <Play className="size-5 fill-current" /> {open ? "Fortsätt passet" : "Starta pass"}
          </Button>
        )}
        <div className="flex items-center gap-2" aria-label={`${week.done} av ${week.goal} pass denna vecka`} data-testid="week-progress">
          <div className="flex flex-1 gap-1" aria-hidden>
            {Array.from({ length: Math.max(week.goal, week.done) }, (_, i) => (
              <span key={i} className={cn("h-1.5 flex-1 rounded-full", i < week.done ? "bg-primary" : "bg-primary/15")} />
            ))}
          </div>
          <span className="shrink-0 text-xs text-muted-foreground tabular">
            {week.done} av {week.goal} pass denna vecka
          </span>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-3">
          {extras}
          <OwnWorkoutDialog className="h-8 w-auto shrink-0 gap-1 border-0 bg-transparent px-0 text-[13px] text-muted-foreground shadow-none hover:bg-transparent hover:text-foreground dark:bg-transparent" />
        </div>
      </div>
      {todays.map((w) => (
        <WorkoutDayCard key={w.id} workout={w} clientId={me.id} />
      ))}
    </section>
  )
}
