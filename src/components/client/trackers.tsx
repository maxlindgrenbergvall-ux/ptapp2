"use client"

import { reward } from "@/components/rewards"
import { Droplet, Minus, Moon, Pencil, Plus, RefreshCw, Unplug, Utensils, Watch, X } from "lucide-react"
import Link from "next/link"
import * as React from "react"
import { toast } from "sonner"

import { WaterGlass } from "@/components/client/water-glass"
import { EmptyState } from "@/components/common"
import { AnimatedNumber, DrawnCheck } from "@/components/motion"
import { FoodPicker } from "@/components/nutrition/food-picker"
import { MacroInline } from "@/components/nutrition/macros"
import { MealTiles } from "@/components/nutrition/meal-tiles"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { confirmDialog } from "@/components/ui/confirm"
import { nutritionPlansFor } from "@/lib/data/selectors"
import { useAppData } from "@/lib/data/store"
import { mealEstimates, mealSplitFor, SPLIT_LABEL } from "@/lib/nutrition/meal-split"
import { addDays, formatShort, todayISO } from "@/lib/date"
import { kcalFromMacros } from "@/lib/foods"
import { useSpring } from "@/lib/spring"
import { getSupabase } from "@/lib/supabase/client"
import { prefersReducedMotion } from "@/lib/use-in-view"
import { cn } from "@/lib/utils"
import { mockSleepRange } from "@/lib/wearables/mock"
import { PROVIDER_LABEL } from "@/lib/wearables/types"
import { groupByMeal, mealForTime, type NewFoodEntry, quickEntry, recentFoods } from "@/lib/nutrition/quick-log"
import { MEAL_LABEL, MEAL_TYPES } from "@/lib/recipes/goals"
import type { FoodEntry, ISODate, MealType, SleepLog, WearableProvider } from "@/types/domain"

// ================================================================ extra mat ===

/**
 * Snabbloggning (v42, Kost-sidan /klient/kost) – så få tryck som möjligt:
 *   1. Måltiden är förvald efter klockslaget (frukost/lunch/middag/mellanmål).
 *   2. Snabbval: det du brukar äta – ett tryck på + loggar samma mängd som sist.
 *   3. Sök eller skanna: träffarna visas direkt i sidan (ingen svävande meny).
 *   4. "Bara kalorier" när du bara vet ungefär hur mycket.
 * Dagens poster står under, grupperade per måltid, med ångra/ta bort.
 *
 * v67: måltidsväljaren glider med fjädern, ett snabbval bekräftas med en bock
 * i knappen, och en borttagen rad fälls ihop mjukt (med Ångra) i stället för
 * att sidan hoppar.
 */
export function ExtraFood({ date }: { date: ISODate }) {
  const { data, me, actions } = useAppData()
  const entries = data.foodEntries.filter((e) => e.clientId === me.id && e.date === date)
  const groups = groupByMeal(entries)
  // Posterna som fanns när sidan öppnades. Allt som tillkommer efteråt är nytt och lyser till en gång.
  const [seen] = React.useState(() => new Set(entries.map((e) => e.id)))
  const [meal, setMeal] = React.useState<MealType>(() => mealForTime(new Date()))
  const [manual, setManual] = React.useState(false)
  const recent = React.useMemo(() => recentFoods(data.foodEntries, me.id, 8), [data.foodEntries, me.id])
  // v89: uppskattat intag per måltid – PT:ns kostschema går före det egna, beräknade dagsmålet.
  const goal = data.goalProfiles.find((g) => g.clientId === me.id)
  const dayTargets = nutritionPlansFor(data, me.id).current?.targets ?? goal?.targets
  const estimates = mealEstimates(dayTargets, goal?.goals)

  // Snabbvalet som just loggades visar en bock en kort stund.
  const [done, setDone] = React.useState<{ id: string; n: number } | null>(null)
  const doneTimer = React.useRef<number | undefined>(undefined)
  React.useEffect(() => () => window.clearTimeout(doneTimer.current), [])
  const flashDone = (productId: string) => {
    setDone((d) => ({ id: productId, n: (d?.n ?? 0) + 1 }))
    window.clearTimeout(doneTimer.current)
    doneTimer.current = window.setTimeout(() => setDone(null), 1100)
  }

  // Raden fälls ihop innan posten tas bort, så att resten glider upp i stället för att hoppa.
  const [leaving, setLeaving] = React.useState<Set<string>>(() => new Set())
  const remove = (e: FoodEntry, row: HTMLElement | null) => {
    if (leaving.has(e.id)) return
    const finish = () => {
      actions.deleteFoodEntry(e.id)
      setLeaving((s) => {
        const next = new Set(s)
        next.delete(e.id)
        return next
      })
      // Ångra lägger tillbaka samma post (ny id; butiken sätter klient och datum).
      toast(`${e.name} borttagen`, { action: { label: "Ångra", onClick: () => actions.addFoodEntry(e.date, e) } })
    }
    if (!row || prefersReducedMotion() || typeof row.animate !== "function") return finish()
    setLeaving((s) => new Set(s).add(e.id))
    const h = row.getBoundingClientRect().height
    row
      .animate(
        [
          { height: `${h}px`, opacity: 1, transform: "translateX(0)" },
          { height: `${h}px`, opacity: 0, transform: "translateX(24px)", offset: 0.55 },
          { height: "0px", opacity: 0, transform: "translateX(24px)", paddingTop: "0px", paddingBottom: "0px" },
        ],
        { duration: 340, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" }
      )
      .finished.then(finish, finish)
  }

  const add = (entry: NewFoodEntry, label = entry.name) => {
    const id = actions.addFoodEntry(date, { ...entry, meal: entry.meal ?? meal })
    toast.success(`${label} tillagd`, {
      description: `${MEAL_LABEL[entry.meal ?? meal]} · ${entry.kcal} kcal`,
      action: { label: "Ångra", onClick: () => actions.deleteFoodEntry(id) },
    })
  }

  const rootRef = React.useRef<HTMLDivElement>(null)
  // v56: + på en måltidsbricka väljer måltiden och lägger markören i sökfältet.
  const quickAdd = (m: MealType) => {
    setMeal(m)
    setManual(false)
    requestAnimationFrame(() => {
      const input = rootRef.current?.querySelector<HTMLInputElement>('input[role="combobox"]')
      if (!input) return
      // v68: sökfältet läggs högt upp (FoodPicker), så att träffarna syns ovanför tangentbordet.
      input.focus({ preventScroll: true })
    })
  }

  return (
    <div className="space-y-4" data-testid="quick-log" ref={rootRef}>
      <MealTiles entries={entries} selected={meal} onQuickAdd={quickAdd} estimates={estimates} />
      {estimates && dayTargets && (
        <p className="-mt-2 text-xs leading-relaxed text-muted-foreground" data-testid="meal-estimate-note">
          Uppskattat per måltid av ditt dagsmål på {dayTargets.kcal.toLocaleString("sv-SE")} kcal ({SPLIT_LABEL[mealSplitFor(goal?.goals).key]}). En riktlinje – flytta gärna
          mellan måltiderna.{" "}
          <Link href="/halsa-och-ansvar" className="font-medium text-foreground underline underline-offset-4">
            Hälsa &amp; ansvar
          </Link>
        </p>
      )}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">Logga mat</h3>
        {/* Måltiden – förvald efter klockan, ett tryck för att byta. */}
        <MealChips value={meal} onChange={setMeal} />
      </div>

      {manual ? (
        <ManualFoodForm
          onCancel={() => setManual(false)}
          onAdd={(f) => {
            add(f)
            setManual(false)
          }}
        />
      ) : (
        <>
          <FoodPicker
            inline
            recent={recent.map((r) => r.product)}
            customFoods={data.customFoods}
            onSaveCustom={actions.saveCustomFood}
            onAdd={(entry) => add(entry)}
          />
          <button type="button" className="text-xs font-medium text-primary underline-offset-4 hover:underline" onClick={() => setManual(true)} data-testid="quick-kcal">
            Bara kalorier – skriv in kcal direkt
          </button>
        </>
      )}

      {/* Snabbval: ett tryck loggar samma mängd som förra gången. */}
      {recent.length > 0 && (
        <section className="space-y-1.5" aria-labelledby="quick-title">
          <h4 id="quick-title" className="text-xs font-medium text-muted-foreground">
            Snabbval · till {MEAL_LABEL[meal].toLowerCase()}
          </h4>
          <ul className="divide-y rounded-xl border" data-testid="quick-recent">
            {recent.slice(0, 6).map(({ product, grams }) => {
              const kcal = quickEntry(product, grams).kcal
              return (
                <li key={product.id} className="flex items-center gap-3 py-1 pr-1 pl-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{product.name}</span>
                    <span className="block text-xs text-muted-foreground tabular">
                      {grams.toLocaleString("sv-SE")} {product.unit ?? "g"} · {kcal} kcal
                    </span>
                  </span>
                  <Button
                    type="button"
                    size="icon"
                    variant="secondary"
                    className="size-10 shrink-0 rounded-full"
                    aria-label={`Lägg till ${product.name}, ${grams} ${product.unit ?? "g"}`}
                    data-testid="quick-add"
                    onClick={() => {
                      add(quickEntry(product, grams, meal))
                      flashDone(product.id)
                    }}
                  >
                    {done?.id === product.id ? <DrawnCheck key={done.n} play={done.n} className="size-4 text-primary" /> : <Plus />}
                  </Button>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {/* Dagens poster per måltid. v46: tomt läge som pekar på hur man loggar, och nya rader lyser till en gång. */}
      {groups.length === 0 && (
        <EmptyState
          compact
          icon={Utensils}
          title={date === todayISO() ? "Inget loggat idag än" : "Inget loggat den här dagen"}
          text="Välj ett snabbval, sök eller skanna streckkoden här ovanför – det tar några sekunder."
          data-testid="food-log-empty"
        />
      )}
      {groups.length > 0 && (
        <section className="space-y-3" aria-label="Loggat" data-testid="food-log">
          {groups.map((g) => (
            <div key={g.meal ?? "other"} className="space-y-1">
              <h4 className="flex items-baseline justify-between px-1 text-xs font-semibold text-muted-foreground">
                <span>{g.label}</span>
                <span className="tabular">
                  <AnimatedNumber value={g.kcal} /> kcal
                </span>
              </h4>
              <ul className="divide-y rounded-xl bg-muted/50">
                {g.entries.map((e) => (
                  <li
                    key={e.id}
                    className={cn("flex items-center gap-3 overflow-hidden rounded-xl px-3 py-2 text-sm", !seen.has(e.id) && "row-flash rise-in", leaving.has(e.id) && "pointer-events-none")}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-baseline gap-1">
                        <span className="truncate">{e.name}</span>
                        {e.grams ? <span className="shrink-0 text-xs text-muted-foreground tabular">· {e.grams.toLocaleString("sv-SE")} {e.unit ?? "g"}</span> : null}
                      </div>
                      <MacroInline value={e} />
                    </div>
                    <span className="shrink-0 tabular">{e.kcal} kcal</span>
                    <button className="touch-target shrink-0 rounded-full p-1.5 text-muted-foreground hover:bg-background" aria-label={`Ta bort ${e.name}`} onClick={(ev) => remove(e, ev.currentTarget.closest("li"))}>
                      <X className="size-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}
    </div>
  )
}

/**
 * Måltidsväljaren (v67): markeringen glider till vald måltid med fjädern i
 * stället för att hoppa. Knapparna är vanliga radioknappar för skärmläsare.
 */
function MealChips({ value, onChange }: { value: MealType; onChange: (m: MealType) => void }) {
  const index = MEAL_TYPES.indexOf(value)
  const pill = React.useRef<HTMLSpanElement>(null)
  const [initial] = React.useState(index)
  const place = (x: number) => `translate3d(calc(${(x * 100).toFixed(3)}% + ${(x * 0.25).toFixed(4)}rem), 0, 0)`
  useSpring(index, (x) => {
    if (pill.current) pill.current.style.transform = place(x)
  })
  return (
    <div className="relative grid grid-cols-4 gap-1 rounded-xl bg-muted p-1" role="radiogroup" aria-label="Måltid" data-testid="meal-chips">
      <span
        ref={pill}
        aria-hidden
        className="absolute top-1 bottom-1 left-1 w-[calc((100%-1.25rem)/4)] rounded-lg bg-background shadow-xs will-change-transform"
        style={{ transform: place(initial) }}
      />
      {MEAL_TYPES.map((m) => (
        <button
          key={m}
          type="button"
          role="radio"
          aria-checked={value === m}
          onClick={() => onChange(m)}
          className={cn(
            "relative min-h-9 rounded-lg px-1 text-xs font-medium transition-colors duration-200 active:scale-95",
            value === m ? "text-foreground" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {MEAL_LABEL[m]}
        </button>
      ))}
    </div>
  )
}

function ManualFoodForm({
  onAdd,
  onCancel,
}: {
  onAdd: (f: { name: string; kcal: number; protein: number; carbs: number; fat: number }) => void
  onCancel: () => void
}) {
  const [f, setF] = React.useState({ name: "", kcal: "", protein: "", carbs: "", fat: "" })
  const n = (v: string) => Math.max(0, Number(v.replace(",", ".")) || 0)
  return (
    <form
      className="space-y-2 rounded-xl border p-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (!f.name.trim()) return toast.error("Skriv vad du åt")
        const protein = n(f.protein)
        const carbs = n(f.carbs)
        const fat = n(f.fat)
        // Saknas kcal räknas det ut från makrona (om de angetts).
        const kcal = f.kcal ? n(f.kcal) : kcalFromMacros(protein, carbs, fat)
        onAdd({ name: f.name.trim().slice(0, 120), kcal: Math.round(kcal), protein, carbs, fat })
      }}
    >
      <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Vad åt du? T.ex. Kanelbulle" aria-label="Namn" autoFocus />
      <div className="grid grid-cols-4 gap-2">
        {(
          [
            ["kcal", "kcal"],
            ["protein", "Protein g"],
            ["carbs", "Kolh. g"],
            ["fat", "Fett g"],
          ] as const
        ).map(([k, label]) => (
          <Input key={k} inputMode="decimal" value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} placeholder={label} aria-label={label} className="text-sm" />
        ))}
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Avbryt
        </Button>
        <Button type="submit" size="sm">
          Lägg till
        </Button>
      </div>
    </form>
  )
}

// =================================================================== vatten ===

const GLASS = 250

/**
 * Vattenmål att dricka (v68): 30 ml per kg kroppsvikt, avrundat till hela glas
 * och begränsat till 1,5–3 l. Utan vikt 2 l. En del av vätskan kommer från maten,
 * så målet för dryck ligger under det totala behovet – 4 l var för mycket.
 */
export const WATER_GOAL_MIN = 1500
export const WATER_GOAL_MAX = 3000
export function waterGoal(weightKg?: number) {
  if (!weightKg) return 2000
  return Math.min(WATER_GOAL_MAX, Math.max(WATER_GOAL_MIN, Math.round((weightKg * 30) / GLASS) * GLASS))
}

/**
 * Vatten (v46): glasen fylls med en mjuk vätskerörelse i stället för att bara byta
 * färg. Varje glas har en fyllning som glider upp (transform: translateY), och
 * flera glas på en gång fylls i tur och ordning – som när man häller. Litrarna
 * räknar mjukt till sitt nya värde. När målet nås ritas en bock och droppen får en
 * ring. Ett halvfullt glas (t.ex. 125 ml) visas halvfullt.
 */
export function WaterTracker({ date }: { date: ISODate }) {
  const { data, me, actions } = useAppData()
  const ml = data.waterLogs.find((w) => w.clientId === me.id && w.date === date)?.ml ?? 0
  const weight = data.clients.find((c) => c.id === me.id)?.weightLog.at(-1)?.kg
  const goal = waterGoal(weight)
  const pct = Math.min(100, Math.round((ml / goal) * 100))
  const reached = ml >= goal

  // Nåddes målet just nu? Byter man dag ska inget firas – glaset visar bara den dagens läge.
  const [track, setTrack] = React.useState({ date, ml, celebrate: 0 })
  if (track.date !== date) setTrack({ date, ml, celebrate: 0 })
  else if (track.ml !== ml) setTrack({ date, ml, celebrate: track.ml < goal && ml >= goal ? track.celebrate + 1 : track.celebrate })
  const { celebrate } = track

  const add = (delta: number) => {
    navigator.vibrate?.(8)
    actions.addWater(date, delta)
    // v52: en liten belöning när dagens vattenmål nås (en gång per dag).
    if (ml < goal && ml + delta >= goal) {
      reward("water", "Vattenmålet i hamn", `${(goal / 1000).toLocaleString("sv-SE")} liter idag. Bra för både pass och huvud.`, { oncePerDay: `water:${date}` })
    }
  }
  const liters = (n: number) => n.toLocaleString("sv-SE", { minimumFractionDigits: 1, maximumFractionDigits: 2 })

  return (
    <section className="rounded-2xl border bg-card p-4 sm:p-5" aria-labelledby="water-title" data-testid="water-tracker">
      <div className="flex items-center gap-4">
        {/* v66: glaset från reklamfilmen – fylls och skvalpar vid varje + och −. */}
        <div className="relative shrink-0" role="img" aria-label={`${liters(ml / 1000)} av ${liters(goal / 1000)} liter`}>
          <WaterGlass level={ml / goal} className="h-24 w-[70px] text-foreground" />
          {celebrate > 0 && <span key={celebrate} aria-hidden className="ring-burst -inset-1 rounded-2xl border-water" />}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <h2 id="water-title" className="flex items-center gap-1.5 font-semibold">
              <Droplet className={cn("size-4 text-water transition-[fill] duration-300", reached && "fill-current")} /> Vatten
            </h2>
            <span className="text-xs text-muted-foreground tabular">
              <AnimatedNumber value={pct} /> %
            </span>
          </div>
          <div>
            <span className="text-2xl font-semibold tracking-tight tabular">
              <AnimatedNumber value={ml / 1000} format={liters} /> l
            </span>{" "}
            {reached ? (
              <span key={celebrate} className={cn("inline-flex items-center gap-1 text-xs font-medium text-primary", celebrate > 0 && "rise-in")} data-testid="water-goal-reached">
                <DrawnCheck play={celebrate} className="size-3.5" /> Dagens mål nått
              </span>
            ) : (
              <span className="text-xs text-muted-foreground">av {liters(goal / 1000)} l</span>
            )}
          </div>
          <div className="flex gap-1.5">
            <Button variant="outline" size="icon" className="shrink-0" aria-label="Ta bort ett glas" onClick={() => add(-Math.min(GLASS, ml))} disabled={ml === 0}>
              <Minus />
            </Button>
            <Button variant="secondary" className="min-w-0 flex-1 px-2" aria-label="Lägg till ett glas, 250 ml" onClick={() => add(GLASS)}>
              <Plus /> 250 ml
            </Button>
            <Button variant="secondary" className="min-w-0 flex-1 px-2" aria-label="Lägg till en flaska, 500 ml" onClick={() => add(500)}>
              <Plus /> 500 ml
            </Button>
          </div>
        </div>
      </div>
    </section>
  )
}

// ==================================================================== sömn ===

const QUALITY = ["Dålig", "Sådär", "Okej", "Bra", "Utmärkt"]

export function SleepTracker({ date }: { date: ISODate }) {
  const { data, me, actions } = useAppData()
  const logs = data.sleepLogs.filter((l) => l.clientId === me.id)
  const tonight = logs.find((l) => l.date === date)
  const [editing, setEditing] = React.useState(false)

  const week = logs.filter((l) => l.date > addDays(date, -7) && l.date <= date)
  const avg = week.length ? week.reduce((s, l) => s + l.hours, 0) / week.length : null

  return (
    <section className="space-y-4 rounded-2xl border bg-card p-5" aria-labelledby="sleep-title">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id="sleep-title" className="flex items-center gap-2 font-semibold">
            <Moon className="size-4 text-primary" /> Sömn i natt
          </h2>
          <p className="text-xs text-muted-foreground">
            {avg !== null ? `Snitt 7 nätter: ${avg.toLocaleString("sv-SE", { maximumFractionDigits: 1 })} h` : "Ingen sömn loggad än"}
          </p>
        </div>
        {tonight && !editing && (
          <Button variant="ghost" size="icon-sm" aria-label="Ändra" onClick={() => setEditing(true)}>
            <Pencil />
          </Button>
        )}
      </div>

      {tonight && !editing ? (
        <SleepSummary log={tonight} />
      ) : (
        <SleepForm
          initial={tonight}
          onSave={(hours, quality) => {
            actions.logSleep(date, hours, quality)
            setEditing(false)
            toast.success("Sömnen är sparad")
          }}
          onCancel={tonight ? () => setEditing(false) : undefined}
        />
      )}
      <SleepWeek logs={logs} today={date} />
    </section>
  )
}

function SleepSummary({ log }: { log: SleepLog }) {
  const total = log.stages ? log.stages.deep + log.stages.light + log.stages.rem + log.stages.awake : 0
  const fromDevice = log.source !== "manual"
  return (
    <div className="space-y-3">
      <div className="flex items-end gap-6">
        <div>
          <div className="text-3xl font-semibold tracking-tight tabular">{log.hours.toLocaleString("sv-SE")} h</div>
          <div className="text-xs text-muted-foreground">
            {fromDevice ? `Från ${log.source === "mock" ? "klockan (demo)" : PROVIDER_LABEL[log.source as WearableProvider]}` : "Manuellt"}
          </div>
        </div>
        {log.sleepScore !== undefined && (
          <div>
            <div className="text-3xl font-semibold tracking-tight text-primary tabular">{log.sleepScore}</div>
            <div className="text-xs text-muted-foreground">Sömnpoäng{log.source !== "manual" && " (beräknad)"}</div>
          </div>
        )}
        {log.quality !== undefined && (
          <div>
            <div className="text-lg font-semibold">{QUALITY[log.quality - 1]}</div>
            <div className="text-xs text-muted-foreground">Känsla</div>
          </div>
        )}
      </div>
      {log.stages && total > 0 && (
        <div className="space-y-2">
          <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full" role="img" aria-label="Sömnsteg">
            {STAGES.map((s) => (
              <span key={s.key} className={cn("h-full", s.className)} style={{ width: `${(log.stages![s.key] / total) * 100}%` }} />
            ))}
          </div>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-muted-foreground sm:grid-cols-4">
            {STAGES.map((s) => (
              <li key={s.key} className="flex items-center gap-1">
                <span aria-hidden className={cn("size-2 rounded-full", s.className)} />
                {s.label} <span className="ml-auto text-foreground tabular whitespace-nowrap sm:ml-0">{fmtMin(log.stages![s.key])}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

// Ett tonat grönt per steg, djupast = mörkast/starkast. Etiketter står alltid bredvid.
const STAGES = [
  { key: "deep", label: "Djup", className: "bg-primary" },
  { key: "rem", label: "REM", className: "bg-primary/65" },
  { key: "light", label: "Lätt", className: "bg-primary/35" },
  { key: "awake", label: "Vaken", className: "bg-muted-foreground/30" },
] as const

const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} m` : `${m} m`)

function SleepForm({
  initial,
  onSave,
  onCancel,
}: {
  initial?: SleepLog
  onSave: (hours: number, quality?: number) => void
  onCancel?: () => void
}) {
  const [hours, setHours] = React.useState(initial?.hours ?? 7.5)
  const [quality, setQuality] = React.useState<number | undefined>(initial?.quality)
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <Button variant="outline" size="icon" aria-label="Minska en halvtimme" onClick={() => setHours((h) => Math.max(0, h - 0.5))}>
          <Minus />
        </Button>
        <div className="flex-1 text-center">
          <div className="text-3xl font-semibold tabular" aria-live="polite">
            {hours.toLocaleString("sv-SE")} h
          </div>
          <div className="text-xs text-muted-foreground">timmar sömn</div>
        </div>
        <Button variant="outline" size="icon" aria-label="Öka en halvtimme" onClick={() => setHours((h) => Math.min(16, h + 0.5))}>
          <Plus />
        </Button>
      </div>
      <div className="grid grid-cols-5 gap-1" role="radiogroup" aria-label="Hur sov du?">
        {QUALITY.map((q, i) => (
          <button
            key={q}
            type="button"
            role="radio"
            aria-checked={quality === i + 1}
            onClick={() => setQuality(i + 1)}
            className={cn(
              "rounded-lg border px-1 py-2 text-xs transition-colors",
              quality === i + 1 ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"
            )}
          >
            {q}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Avbryt
          </Button>
        )}
        <Button className="flex-1" onClick={() => onSave(hours, quality)}>
          Spara sömn
        </Button>
      </div>
    </div>
  )
}

/** Sju senaste nätterna som små staplar (tim­mar), med värdet i text under. */
function SleepWeek({ logs, today }: { logs: SleepLog[]; today: ISODate }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6))
  const max = 10
  return (
    <ol className="grid grid-cols-7 items-end gap-1.5" aria-label="Sömn senaste veckan">
      {days.map((d) => {
        const l = logs.find((x) => x.date === d)
        return (
          <li key={d} className="flex flex-col items-center gap-1" title={l ? `${formatShort(d)}: ${l.hours} h` : formatShort(d)}>
            <div className="flex h-12 w-full items-end rounded-md bg-muted">
              {l && <div className="w-full rounded-md bg-primary/70" style={{ height: `${Math.min(100, (l.hours / max) * 100)}%` }} />}
            </div>
            <span className="text-[10px] text-muted-foreground tabular">{l ? l.hours.toLocaleString("sv-SE") : "–"}</span>
          </li>
        )
      })}
    </ol>
  )
}

// =============================================================== wearables ===

const PROVIDERS: { id: WearableProvider; web: boolean; note: string }[] = [
  { id: "fitbit", web: true, note: "Sömn, sömnsteg och poäng synkas automatiskt." },
  { id: "apple_health", web: false, note: "Kräver Coavira-appen för iPhone (kommer). Data finns bara på telefonen." },
  { id: "google_fit", web: false, note: "Kräver Coavira-appen för Android (kommer) via Health Connect." },
]

export function WearablesCard() {
  const { data, me, mode, actions } = useAppData()
  const [busy, setBusy] = React.useState<string | null>(null)

  // Resultat från OAuth-flödet (?wearable=…) visas som en notis.
  React.useEffect(() => {
    const url = new URL(window.location.href)
    const status = url.searchParams.get("wearable")
    if (!status) return
    const messages: Record<string, () => void> = {
      ansluten: () => toast.success("Fitbit är ansluten och sömnen är synkad"),
      "ansluten-demo": () => toast.success("Ansluten (demo-enhet – inga Fitbit-nycklar konfigurerade än)"),
      nekad: () => toast("Anslutningen avbröts"),
      fel: () => toast.error("Anslutningen misslyckades. Försök igen."),
      "kraver-app": () => toast("Den här källan kräver mobilappen"),
      "ej-aktiverad": () => toast("Den här källan är inte aktiverad än"),
    }
    messages[status]?.()
    url.searchParams.delete("wearable")
    window.history.replaceState(null, "", url)
  }, [])

  const refresh = async () => {
    const { reloadSleepAndWearables } = await import("@/lib/data/supabase-source")
    const fresh = await reloadSleepAndWearables(getSupabase())
    actions.applySleepSync(fresh.sleepLogs)
    actions.setWearables(fresh.wearables)
  }

  const demoSync = (provider: WearableProvider, days: number) => {
    const to = todayISO()
    const logs = mockSleepRange(addDays(to, -(days - 1)), to).map(
      (r): SleepLog => ({ clientId: me.id, date: r.date, hours: r.hours, stages: r.stages, sleepScore: r.sleepScore, source: "mock" })
    )
    actions.applySleepSync(logs)
    const now = new Date().toISOString()
    const others = data.wearables.filter((w) => w.provider !== provider)
    actions.setWearables([...others, { provider, status: "active", connectedAt: now, lastSyncedAt: now }])
  }

  const connect = (provider: WearableProvider) => {
    if (mode === "demo") {
      demoSync(provider, 14)
      toast.success(`${PROVIDER_LABEL[provider]} ansluten (demo)`)
      return
    }
    // Full sidladdning: API-routen skickar vidare till leverantörens inloggning (extern sida).
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/api/wearables/${provider}/connect`)
  }

  const sync = async () => {
    setBusy("sync")
    try {
      if (mode === "demo") {
        data.wearables.forEach((w) => demoSync(w.provider, 7))
      } else {
        const res = await fetch("/api/wearables/sync", { method: "POST" })
        if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Synk misslyckades")
        await refresh()
      }
      toast.success("Sömnen är synkad")
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Synk misslyckades")
    } finally {
      setBusy(null)
    }
  }

  const disconnect = async (provider: WearableProvider) => {
    if (!(await confirmDialog({ title: `Koppla från ${PROVIDER_LABEL[provider]}?`, description: "Redan synkad sömn ligger kvar.", confirmLabel: "Koppla från" }))) return
    setBusy(provider)
    try {
      if (mode === "supabase") {
        const { error } = await getSupabase().from("wearable_connections").delete().eq("provider", provider)
        if (error) throw new Error(error.message)
      }
      actions.setWearables(data.wearables.filter((w) => w.provider !== provider))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Kunde inte koppla från")
    } finally {
      setBusy(null)
    }
  }

  const connected = data.wearables.filter((w) => w.status !== "revoked")

  return (
    <section className="space-y-3 rounded-2xl border bg-card p-5" aria-labelledby="wearables-title">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id="wearables-title" className="flex items-center gap-2 font-semibold">
            <Watch className="size-4 text-primary" /> Klocka och hälsoappar
          </h2>
          <p className="text-xs text-muted-foreground">Hämta sömn automatiskt i stället för att logga för hand.</p>
        </div>
        {connected.length > 0 && (
          <Button variant="outline" size="sm" onClick={sync} disabled={busy !== null}>
            <RefreshCw className={cn(busy === "sync" && "animate-spin")} /> Synka
          </Button>
        )}
      </div>
      <ul className="divide-y">
        {PROVIDERS.map((p) => {
          const conn = connected.find((c) => c.provider === p.id)
          return (
            <li key={p.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-sm font-medium">
                  {PROVIDER_LABEL[p.id]}
                  {conn && (
                    <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", conn.status === "error" ? "bg-destructive/15 text-destructive" : "bg-primary/15 text-primary")}>
                      {conn.status === "error" ? "Fel" : "Ansluten"}
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {conn?.lastSyncedAt ? `Senast synkad ${new Date(conn.lastSyncedAt).toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" })}` : p.note}
                </p>
              </div>
              {conn ? (
                <Button variant="ghost" size="sm" onClick={() => disconnect(p.id)} disabled={busy !== null} aria-label={`Koppla från ${PROVIDER_LABEL[p.id]}`}>
                  <Unplug />
                </Button>
              ) : (
                <Button variant={p.web ? "secondary" : "ghost"} size="sm" disabled={!p.web} onClick={() => connect(p.id)}>
                  {p.web ? "Anslut" : "Kommer"}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

