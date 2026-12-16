"use client"

import { ArrowDown, ArrowUp, Flag, Footprints, Pause, Pencil, Play, Plus, RotateCcw, Timer, Trash2, Trophy, Undo2 } from "lucide-react"
import * as React from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { useAppData } from "@/lib/data/store"
import { todayISO } from "@/lib/date"
import {
  formatDuration,
  HYROX_DIVISIONS,
  HYROX_FORMATS,
  HYROX_STATIONS,
  hyroxPlan,
  hyroxSegments,
  MAX_PLAN_ITEMS,
  movePlanItem,
  planSegments,
  RUN_DISTANCES,
  runDetail,
  sanitizePlan,
  stationItem,
  summarize,
  type HyroxDivision,
  type HyroxFormat,
  type HyroxStation,
  type PlanItem,
  type Segment,
} from "@/lib/hyrox"
import { cn } from "@/lib/utils"

/**
 * v93: Hyrox-tidtagning. Hyrox mäts på tid: klockan går hela passet och ett tryck
 * på "Klar" sparar mellantiden för delen (löpning, station och valfritt Roxzone).
 * Efteråt: totaltid, löpning (snitt per km), stationer, Roxzone och var tiden försvann.
 * Pågående pass och de senaste resultaten sparas i webbläsaren (överlever en omladdning).
 * v94: upplägget går att ändra – lägg till, ta bort och flytta löpningar och
 * stationer, ändra distanser och mängder. Eget upplägg sparas till nästa gång.
 */
const RUN_KEY = "coavira:hyrox:run:v2"
const HISTORY_KEY = "coavira:hyrox:history:v1"
const CUSTOM_KEY = "coavira:hyrox:custom:v1"

type FormatKey = HyroxFormat | "custom"
type Setup = { format: FormatKey; division: HyroxDivision; roxzone: boolean }
type Running = Setup & { segments: Segment[]; startedAt: number; marks: number[]; pausedAt: number | null; pausedMs: number }
type Result = Setup & { date: string; splits: number[]; segments?: Segment[] }

const formatLabel = (f: FormatKey) => (f === "custom" ? "Eget upplägg" : (HYROX_FORMATS.find((x) => x.key === f)?.label ?? "Hyrox"))
/** Delarna för ett sparat resultat (äldre resultat sparade bara formatet). */
const resultSegments = (r: Result) => r.segments ?? hyroxSegments(r.format === "custom" ? "full" : r.format, r.division, r.roxzone)

const load = <T,>(key: string): T | null => {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}
const save = (key: string, value: unknown) => {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(value))
  } catch {}
}

const KIND_STYLE: Record<Segment["kind"], string> = {
  run: "bg-sky-500/12 text-sky-600 dark:text-sky-300",
  station: "bg-primary/15 text-primary",
  roxzone: "bg-muted text-muted-foreground",
}
const KIND_LABEL: Record<Segment["kind"], string> = { run: "Löpning", station: "Station", roxzone: "Roxzone" }

export function HyroxTimer() {
  const { actions } = useAppData()
  const [setup, setSetup] = React.useState<Setup>({ format: "full", division: "open_m", roxzone: false })
  const [custom, setCustom] = React.useState<PlanItem[] | null>(null)
  const [editing, setEditing] = React.useState(false)
  const [run, setRun] = React.useState<Running | null>(null)
  const [result, setResult] = React.useState<Result | null>(null)
  const [history, setHistory] = React.useState<Result[]>([])
  const [now, setNow] = React.useState(() => Date.now())

  // Återuppta ett pågående pass efter omladdning.
  React.useEffect(() => {
    const r = load<Running>(RUN_KEY)
    // eslint-disable-next-line react-hooks/set-state-in-effect -- läser localStorage efter hydreringen
    if (r?.startedAt && Array.isArray(r.segments)) setRun(r)
    setHistory(load<Result[]>(HISTORY_KEY) ?? [])
    setCustom(sanitizePlan(load<unknown>(CUSTOM_KEY)))
  }, [])
  React.useEffect(() => {
    if (!run || run.pausedAt) return
    const id = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(id)
  }, [run])
  // Håll skärmen tänd medan klockan går (där webbläsaren tillåter det).
  React.useEffect(() => {
    if (!run) return
    let lock: { release: () => Promise<void> } | null = null
    const nav = navigator as Navigator & { wakeLock?: { request: (t: "screen") => Promise<{ release: () => Promise<void> }> } }
    nav.wakeLock
      ?.request("screen")
      .then((l) => (lock = l))
      .catch(() => {})
    return () => void lock?.release().catch(() => {})
  }, [run])

  const plan: PlanItem[] = setup.format === "custom" ? (custom ?? hyroxPlan("full")) : hyroxPlan(setup.format)
  const segments = run?.segments ?? planSegments(plan, setup.division, setup.roxzone)
  /** Ändra upplägget: blir "Eget upplägg" och sparas i webbläsaren. */
  const editPlan = (next: PlanItem[]) => {
    const items = next.slice(0, MAX_PLAN_ITEMS)
    setCustom(items)
    save(CUSTOM_KEY, items)
    setSetup((s) => ({ ...s, format: "custom" }))
  }

  const update = (r: Running | null) => {
    setRun(r)
    save(RUN_KEY, r)
  }
  const elapsed = (r: Running, at = now) => (r.pausedAt ?? at) - r.startedAt - r.pausedMs
  const start = () => {
    setResult(null)
    setNow(Date.now())
    if (!segments.length) return toast.error("Upplägget är tomt – lägg till en löpning eller station")
    setEditing(false)
    update({ ...setup, segments, startedAt: Date.now(), marks: [], pausedAt: null, pausedMs: 0 })
  }
  const lap = () => {
    if (!run || run.pausedAt) return
    // eslint-disable-next-line react-hooks/purity -- händelsehanterare, körs inte vid rendering
    const t = elapsed(run, Date.now())
    const marks = [...run.marks, t]
    if (marks.length >= segments.length) return finish({ ...run, marks })
    update({ ...run, marks })
  }
  const undo = () => run && run.marks.length && update({ ...run, marks: run.marks.slice(0, -1) })
  const togglePause = () => {
    if (!run) return
    if (run.pausedAt) update({ ...run, pausedMs: run.pausedMs + (Date.now() - run.pausedAt), pausedAt: null })
    else update({ ...run, pausedAt: Date.now() })
  }
  const finish = (r: Running) => {
    const splits = r.marks.map((m, i) => Math.round((m - (r.marks[i - 1] ?? 0)) / 1000))
    const res: Result = { format: r.format, division: r.division, roxzone: r.roxzone, date: todayISO(), splits, segments: r.segments }
    const next = [res, ...history].slice(0, 10)
    setHistory(next)
    save(HISTORY_KEY, next)
    setResult(res)
    update(null)
  }
  const abort = () => update(null)

  // ------------------------------------------------------------ resultat ---
  if (result) {
    const segs = resultSegments(result)
    const sum = summarize(segs, result.splits)
    const best = history.filter((h) => h.format === result.format && h !== result).reduce<number | null>((b, h) => {
      const tot = h.splits.reduce((a, x) => a + x, 0)
      return b === null || tot < b ? tot : b
    }, null)
    return (
      <div className="space-y-4" data-testid="hyrox-result">
        <section className="rounded-3xl border border-primary/30 bg-gradient-to-br from-primary/15 via-card to-card p-5 shadow-card">
          <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-primary uppercase">
            <Trophy className="size-3.5" aria-hidden /> {formatLabel(result.format)}
          </p>
          <p className="mt-1 text-5xl font-bold tracking-tight tabular" data-testid="hyrox-total">
            {formatDuration(sum.totalSec)}
          </p>
          {best !== null && (
            <p className={cn("mt-1 text-sm font-medium", sum.totalSec < best ? "text-primary" : "text-muted-foreground")}>
              {sum.totalSec < best ? `Nytt bästa! ${formatDuration(best - sum.totalSec)} snabbare än förra rekordet` : `Ditt bästa: ${formatDuration(best)}`}
            </p>
          )}
        </section>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="hyrox-breakdown">
          <Stat label="Löpning" value={formatDuration(sum.runSec)} sub={sum.avgRunSec ? `${formatDuration(sum.avgRunSec)} /km i snitt` : undefined} />
          <Stat label="Stationer" value={formatDuration(sum.stationSec)} sub={`${segs.filter((s) => s.kind === "station").length} st`} />
          <Stat label="Roxzone" value={result.roxzone ? formatDuration(sum.roxzoneSec) : "–"} sub={result.roxzone ? "växlingarna" : "mättes inte"} />
          <Stat label="Tapp i löpfart" value={sum.runFadeSec === null ? "–" : `${sum.runFadeSec > 0 ? "+" : sum.runFadeSec < 0 ? "−" : ""}${formatDuration(Math.abs(sum.runFadeSec))}`} sub="sista mot första löpningen" />
        </div>
        {(sum.slowestStation || sum.slowestRun) && (
          <p className="rounded-2xl bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
            Mest tid försvann på <span className="font-semibold text-foreground">{sum.slowestStation?.label}</span>
            {sum.slowestStation ? ` (${formatDuration(sum.slowestStation.sec)})` : ""}. Långsammaste löpningen var{" "}
            <span className="font-semibold text-foreground">{sum.slowestRun?.label.toLowerCase()}</span>
            {sum.slowestRun ? ` (${formatDuration(sum.slowestRun.sec)})` : ""}. Där finns sekunderna att hämta.
          </p>
        )}
        <SplitList segments={segs} splits={result.splits} />
        <div className="flex flex-col gap-2 sm:flex-row">
          {result.format === "full" && (
            <Button
              size="lg"
              className="flex-1"
              data-testid="hyrox-save-pr"
              onClick={() => {
                actions.addProgressEntry("hyrox_total", sum.totalSec, result.date, "Hyrox-tidtagning")
                toast.success(`Hyrox-tid ${formatDuration(sum.totalSec)} sparad i Framsteg`)
              }}
            >
              <Trophy /> Spara som Hyrox-tid
            </Button>
          )}
          <Button size="lg" variant="outline" className="flex-1" onClick={() => setResult(null)} data-testid="hyrox-new">
            <RotateCcw /> Ny tidtagning
          </Button>
        </div>
      </div>
    )
  }

  // ------------------------------------------------------------- klockan ---
  if (run) {
    const i = run.marks.length
    const seg = segments[i]
    const nextSeg = segments[i + 1]
    const total = elapsed(run)
    const segSec = (total - (run.marks.at(-1) ?? 0)) / 1000
    return (
      <div className="space-y-4" data-testid="hyrox-running" data-paused={run.pausedAt ? "1" : undefined}>
        <section className="rounded-3xl border bg-card p-5 text-center shadow-card">
          <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">Total tid</p>
          <p className={cn("text-6xl font-bold tracking-tight tabular", run.pausedAt && "opacity-50")} data-testid="hyrox-clock">
            {formatDuration(total / 1000)}
          </p>
          <div className="mt-4 flex gap-1" aria-hidden>
            {segments.map((s, j) => (
              <span key={j} className={cn("h-1.5 flex-1 rounded-full", j < i ? (s.kind === "run" ? "bg-sky-500" : s.kind === "station" ? "bg-primary" : "bg-muted-foreground/50") : j === i ? "animate-pulse bg-foreground/60" : "bg-muted")} />
            ))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground tabular">
            Del {i + 1} av {segments.length}
          </p>
        </section>
        {seg && (
          <section className="rounded-3xl border-2 border-primary/40 bg-primary/[0.06] p-5" data-testid="hyrox-current" data-kind={seg.kind}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className={cn("inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold", KIND_STYLE[seg.kind])}>{KIND_LABEL[seg.kind]}</span>
                <p className="mt-1.5 truncate text-2xl font-bold">{seg.label}</p>
                {seg.detail && <p className="text-sm text-muted-foreground">{seg.detail}</p>}
              </div>
              <p className="shrink-0 text-3xl font-semibold tabular" data-testid="hyrox-seg-clock">
                {formatDuration(segSec)}
              </p>
            </div>
            {nextSeg && <p className="mt-3 text-xs text-muted-foreground">Sedan: {nextSeg.label}</p>}
          </section>
        )}
        <Button size="lg" className="h-20 w-full rounded-3xl text-xl" onClick={lap} disabled={Boolean(run.pausedAt)} data-testid="hyrox-lap">
          <Flag className="size-6" /> {nextSeg ? "Klar – nästa" : "Målgång"}
        </Button>
        <div className="grid grid-cols-3 gap-2">
          <Button variant="outline" onClick={undo} disabled={!run.marks.length} data-testid="hyrox-undo">
            <Undo2 /> Ångra
          </Button>
          <Button variant="outline" onClick={togglePause} data-testid="hyrox-pause">
            {run.pausedAt ? <Play /> : <Pause />} {run.pausedAt ? "Fortsätt" : "Paus"}
          </Button>
          <Button variant="ghost" className="text-destructive" onClick={abort} data-testid="hyrox-abort">
            Avbryt
          </Button>
        </div>
        {run.marks.length > 0 && <SplitList segments={segments} splits={run.marks.map((m, j) => Math.round((m - (run.marks[j - 1] ?? 0)) / 1000))} />}
      </div>
    )
  }

  // --------------------------------------------------------------- start ---
  return (
    <div className="space-y-4" data-testid="hyrox-setup">
      <section className="space-y-2">
        <h2 className="px-1 text-sm font-semibold">Pass</h2>
        <div className="grid gap-2" role="radiogroup" aria-label="Pass">
          {[...HYROX_FORMATS, ...(custom ? [{ key: "custom" as const, label: "Eget upplägg", description: `${custom.length} delar – ditt sparade upplägg` }] : [])].map((f) => (
            <button
              key={f.key}
              type="button"
              role="radio"
              aria-checked={setup.format === f.key}
              onClick={() => setSetup({ ...setup, format: f.key })}
              className={cn("flex min-h-14 flex-col rounded-2xl border px-4 py-2.5 text-left transition-colors", setup.format === f.key ? "border-primary bg-primary/10" : "bg-card hover:bg-muted/40")}
              data-testid={`hyrox-format-${f.key}`}
            >
              <span className="font-semibold">{f.label}</span>
              <span className="text-xs text-muted-foreground">{f.description}</span>
            </button>
          ))}
        </div>
      </section>
      <section className="space-y-2">
        <h2 className="px-1 text-sm font-semibold">Division (vikter)</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Division">
          {HYROX_DIVISIONS.map((d) => (
            <button
              key={d.key}
              type="button"
              role="radio"
              aria-checked={setup.division === d.key}
              onClick={() => setSetup({ ...setup, division: d.key })}
              className={cn("min-h-11 rounded-full border px-3 text-sm font-medium transition-colors", setup.division === d.key ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted/40")}
              data-testid={`hyrox-division-${d.key}`}
            >
              {d.label}
            </button>
          ))}
        </div>
      </section>
      <label className="flex min-h-14 cursor-pointer items-center gap-3 rounded-2xl border bg-card px-4 py-2.5">
        <input type="checkbox" className="size-5 accent-[var(--primary)]" checked={setup.roxzone} onChange={(e) => setSetup({ ...setup, roxzone: e.target.checked })} data-testid="hyrox-roxzone" />
        <span className="min-w-0">
          <span className="block font-medium">Mät Roxzone</span>
          <span className="block text-xs text-muted-foreground">Växlingen in och ut från varje station tas som egna tider – där tappar många minuter.</span>
        </span>
      </label>
      <section className="rounded-2xl border bg-card p-4 shadow-card" data-testid="hyrox-plan">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">
            {formatLabel(setup.format)} · {segments.length} delar
          </h2>
          <Button variant={editing ? "default" : "outline"} size="sm" className="h-8 rounded-full" onClick={() => setEditing(!editing)} aria-pressed={editing} data-testid="hyrox-edit">
            <Pencil /> {editing ? "Klar" : "Ändra upplägg"}
          </Button>
        </div>
        {editing ? (
          <PlanEditor plan={plan} onChange={editPlan} />
        ) : (
          <ol className="mt-2 space-y-1">
            {segments
              .filter((s) => s.kind !== "roxzone")
              .map((s, j) => (
                <li key={j} className="flex items-center gap-2 text-sm">
                  <span className={cn("w-16 shrink-0 rounded-full px-2 py-0.5 text-center text-[11px] font-semibold", KIND_STYLE[s.kind])}>{KIND_LABEL[s.kind]}</span>
                  <span className="min-w-0 flex-1 truncate">{s.label}</span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular">{s.detail}</span>
                </li>
              ))}
          </ol>
        )}
        <p className="mt-3 text-[11px] text-muted-foreground">Vikter enligt Hyrox regelbok (släden inklusive slädens vikt). Kontrollera aktuell regelbok inför ett lopp.</p>
      </section>
      <Button size="lg" className="h-16 w-full rounded-3xl text-lg" onClick={start} data-testid="hyrox-start">
        <Timer className="size-5" /> Starta klockan
      </Button>
      {history.length > 0 && (
        <section className="space-y-2" data-testid="hyrox-history">
          <h2 className="px-1 text-sm font-semibold">Senaste tider</h2>
          <ul className="divide-y rounded-2xl border bg-card">
            {history.slice(0, 5).map((h, j) => (
              <li key={j} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="min-w-0 truncate">
                  {formatLabel(h.format)} <span className="text-xs text-muted-foreground">· {h.date}</span>
                </span>
                <span className="font-semibold tabular">{formatDuration(h.splits.reduce((a, b) => a + b, 0))}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-2xl border bg-card px-3.5 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-xl font-bold tabular">{value}</p>
      {sub && <p className="text-[11px] text-muted-foreground">{sub}</p>}
    </div>
  )
}

function SplitList({ segments, splits }: { segments: Segment[]; splits: number[] }) {
  const max = Math.max(1, ...splits)
  return (
    <section className="rounded-2xl border bg-card p-4" data-testid="hyrox-splits">
      <h2 className="text-sm font-semibold">Mellantider</h2>
      <ol className="mt-2 space-y-1.5">
        {splits.map((sec, j) => {
          const s = segments[j]
          if (!s) return null
          return (
            <li key={j} className="grid grid-cols-[5.5rem_1fr_3.5rem] items-center gap-2 text-sm">
              <span className="truncate text-xs text-muted-foreground">{s.label}</span>
              <span className="h-2 overflow-hidden rounded-full bg-muted">
                <span className={cn("block h-full rounded-full", s.kind === "run" ? "bg-sky-500" : s.kind === "station" ? "bg-primary" : "bg-muted-foreground/50")} style={{ width: `${(sec / max) * 100}%` }} />
              </span>
              <span className="text-right font-medium tabular">{formatDuration(sec)}</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** v94: redigera upplägget – distans per löpning, namn och mängd per station, ordning och fler delar. */
function PlanEditor({ plan, onChange }: { plan: PlanItem[]; onChange: (plan: PlanItem[]) => void }) {
  const set = (i: number, item: PlanItem) => onChange(plan.map((p, j) => (j === i ? item : p)))
  const full = plan.length >= MAX_PLAN_ITEMS
  let run = 0
  return (
    <div className="mt-3 space-y-2" data-testid="hyrox-editor">
      <ol className="space-y-1.5">
        {plan.map((item, i) => {
          if (item.kind === "run") run++
          return (
            <li key={i} className="flex items-center gap-1.5 rounded-xl border bg-background/60 p-1.5" data-testid="hyrox-edit-row" data-kind={item.kind}>
              <span className={cn("grid size-8 shrink-0 place-items-center rounded-lg", KIND_STYLE[item.kind])} aria-hidden>
                {item.kind === "run" ? <Footprints className="size-4" /> : <Timer className="size-4" />}
              </span>
              {item.kind === "run" ? (
                <label className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                  <span className="shrink-0 font-medium">Löpning {run}</span>
                  <select
                    className="h-9 min-w-0 flex-1 rounded-lg border bg-card px-2 text-sm"
                    value={item.meters}
                    onChange={(e) => set(i, { kind: "run", meters: Number(e.target.value) })}
                    aria-label={`Distans för löpning ${run}`}
                    data-testid="hyrox-run-m"
                  >
                    {[...new Set([...RUN_DISTANCES, item.meters])].sort((a, b) => a - b).map((m) => (
                      <option key={m} value={m}>
                        {runDetail(m)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-1.5">
                  <input
                    className="h-9 min-w-0 rounded-lg border bg-card px-2 text-sm font-medium"
                    value={item.name}
                    maxLength={40}
                    onChange={(e) => set(i, { ...item, name: e.target.value, station: undefined })}
                    aria-label="Station"
                    data-testid="hyrox-station-name"
                  />
                  <input
                    className="h-9 min-w-0 rounded-lg border bg-card px-2 text-sm tabular"
                    value={item.amount}
                    maxLength={30}
                    onChange={(e) => set(i, { ...item, amount: e.target.value })}
                    aria-label={`Mängd för ${item.name || "stationen"}`}
                    placeholder="t.ex. 50 m"
                    data-testid="hyrox-station-amount"
                  />
                </span>
              )}
              <span className="flex shrink-0">
                <Button type="button" variant="ghost" size="icon-sm" aria-label="Flytta upp" disabled={i === 0} onClick={() => onChange(movePlanItem(plan, i, -1))}>
                  <ArrowUp />
                </Button>
                <Button type="button" variant="ghost" size="icon-sm" aria-label="Flytta ned" disabled={i === plan.length - 1} onClick={() => onChange(movePlanItem(plan, i, 1))}>
                  <ArrowDown />
                </Button>
                <Button type="button" variant="ghost" size="icon-sm" className="text-destructive" aria-label="Ta bort" onClick={() => onChange(plan.filter((_, j) => j !== i))} data-testid="hyrox-remove">
                  <Trash2 />
                </Button>
              </span>
            </li>
          )
        })}
      </ol>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" disabled={full} onClick={() => onChange([...plan, { kind: "run", meters: 1000 }])} data-testid="hyrox-add-run">
          <Plus /> Löpning
        </Button>
        <label className="relative">
          <span className="sr-only">Lägg till station</span>
          <select
            className="h-9 w-full appearance-none rounded-md border bg-card px-3 text-center text-sm font-medium disabled:opacity-50"
            value=""
            disabled={full}
            onChange={(e) => {
              const v = e.target.value
              if (!v) return
              onChange([...plan, v === "own" ? { kind: "station", name: "Egen övning", amount: "" } : stationItem(v as HyroxStation["key"])])
            }}
            data-testid="hyrox-add-station"
          >
            <option value="">+ Station</option>
            {HYROX_STATIONS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.name}
              </option>
            ))}
            <option value="own">Egen övning …</option>
          </select>
        </label>
      </div>
      <p className="text-[11px] text-muted-foreground">Ändringarna sparas som ”Eget upplägg”. Välj ett färdigt format ovan för att börja om.</p>
    </div>
  )
}
