"use client"

import { ChevronRight, Timer } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import * as React from "react"

import { SettingsHeader } from "@/components/settings/settings-page"
import { SplitBuilder } from "@/components/workouts/split-builder"
import { ActiveSplitOverview } from "@/components/workouts/next-workout"
import { useAppData } from "@/lib/data/store"
import { useT } from "@/lib/i18n/provider"

/**
 * Träningsschema (v43): har klienten ett aktivt schema visas det (passen i
 * ordning, vilket som står på tur, dagar per vecka) – annars splitbiblioteket.
 */
export default function SchedulePage() {
  const { data, me } = useAppData()
  const active = data.activeSplits.some((s) => s.clientId === me.id)
  const router = useRouter()
  const [changing, setChanging] = React.useState(false)
  const t = useT()
  // v93: Hyrox-tidtagningen lyfts fram för den som tränar Hyrox eller hybrid.
  const hyrox = (data.preferences?.trainingInterests ?? []).some((i) => i === "hyrox" || i === "hybrid")
  return (
    <div className="space-y-5">
      {/* v58: "Upplägg / Tips" på användarens språk – löpning, Hyrox och hybrid lyfts fram efter intressena. */}
      <SettingsHeader title={t("plans.title")} description={t("plans.lead")} />
      <Link
        href="/klient/hyrox"
        className={hyrox ? "flex min-h-16 items-center gap-3 rounded-2xl border border-primary/35 bg-primary/[0.07] px-4 py-3 transition-colors hover:bg-primary/10" : "flex min-h-14 items-center gap-3 rounded-2xl border bg-card px-4 py-2.5 transition-colors hover:bg-muted/40"}
        data-testid="hyrox-timer-link"
      >
        <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-xl bg-primary/15 text-primary">
          <Timer className="size-[18px]" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Hyrox-tidtagning</span>
          <span className="block text-xs text-muted-foreground">Ta tid på simuleringar – mellantider per löpning, station och Roxzone</span>
        </span>
        <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
      </Link>
      {active && !changing ? (
        <ActiveSplitOverview onChange={() => setChanging(true)} />
      ) : (
        // Efter sparandet: till startsidan, där Nästa pass startar första passet.
        <SplitBuilder
          mode="client"
          onDone={() => {
            setChanging(false)
            router.push("/klient")
          }}
        />
      )}
    </div>
  )
}
