/**
 * v93: Hyrox – formatet och hur det mäts.
 *
 * Ett Hyrox-lopp är 8 × (1 km löpning + en station) i fast ordning. Det mäts på
 * tid ("for time"): totaltiden avgör, och resultatet delas upp i mellantider –
 * varje löpning, varje station och Roxzone (växlingszonen mellan löpbanan och
 * stationerna). Träningspass mäts på samma sätt: tid per varv, snittfart på
 * löpningen ("compromised running" – löpning på trötta ben) och tid per station.
 *
 * Vikterna följer Hyrox regelbok (Open/Pro, dam/herr; släden inklusive slädens vikt).
 * Regelboken uppdateras varje säsong – kontrollera på hyrox.com inför ett lopp.
 */

export type HyroxDivision = "open_w" | "open_m" | "pro_w" | "pro_m"
export const HYROX_DIVISIONS: { key: HyroxDivision; label: string }[] = [
  { key: "open_w", label: "Open dam" },
  { key: "open_m", label: "Open herr" },
  { key: "pro_w", label: "Pro dam" },
  { key: "pro_m", label: "Pro herr" },
]

export type HyroxStation = {
  key: "ski" | "sled_push" | "sled_pull" | "bbj" | "row" | "farmers" | "lunges" | "wall_balls"
  name: string
  exerciseId: string
  /** Distans i meter (eller antal reps för wall balls). */
  amount: string
  /** Last per division, i klartext. */
  load: Partial<Record<HyroxDivision, string>>
}

/** De åtta stationerna i loppets ordning. */
export const HYROX_STATIONS: HyroxStation[] = [
  { key: "ski", name: "SkiErg", exerciseId: "e-skierg", amount: "1 000 m", load: {} },
  { key: "sled_push", name: "Sled Push", exerciseId: "e-sledpush", amount: "50 m", load: { open_w: "102 kg", open_m: "152 kg", pro_w: "152 kg", pro_m: "202 kg" } },
  { key: "sled_pull", name: "Sled Pull", exerciseId: "e-sledpull", amount: "50 m", load: { open_w: "78 kg", open_m: "103 kg", pro_w: "103 kg", pro_m: "153 kg" } },
  { key: "bbj", name: "Burpee Broad Jumps", exerciseId: "e-burpee-bj", amount: "80 m", load: {} },
  { key: "row", name: "Rodd", exerciseId: "e-row-erg", amount: "1 000 m", load: {} },
  { key: "farmers", name: "Farmers Carry", exerciseId: "e-farmers", amount: "200 m", load: { open_w: "2 × 16 kg", open_m: "2 × 24 kg", pro_w: "2 × 24 kg", pro_m: "2 × 32 kg" } },
  { key: "lunges", name: "Sandbag Lunges", exerciseId: "e-sandbag", amount: "100 m", load: { open_w: "10 kg", open_m: "20 kg", pro_w: "20 kg", pro_m: "30 kg" } },
  { key: "wall_balls", name: "Wall Balls", exerciseId: "e-wallball", amount: "100 reps", load: { open_w: "4 kg · 2,7 m", open_m: "6 kg · 3 m", pro_w: "6 kg · 2,7 m", pro_m: "9 kg · 3 m" } },
]

export type HyroxFormat = "full" | "half" | "compromised"
export const HYROX_FORMATS: { key: HyroxFormat; label: string; description: string }[] = [
  { key: "full", label: "Hel simulering", description: "8 × (1 km + station) – som ett riktigt lopp" },
  { key: "half", label: "Halv simulering", description: "Stationerna 1–4 med 1 km löpning före varje" },
  { key: "compromised", label: "Compromised running", description: "4 × (1 km + Sled Push / Wall Balls växelvis) – löpning på trötta ben" },
]

export type SegmentKind = "run" | "station" | "roxzone"
export type Segment = { kind: SegmentKind; label: string; detail?: string; meters?: number }

/**
 * v94: upplägget som går att ändra – löpningar (meter) och stationer (namn och
 * mängd; en Hyrox-station får vikten från divisionen). Delarna tas i ordning.
 */
export type PlanItem = { kind: "run"; meters: number } | { kind: "station"; name: string; amount: string; station?: HyroxStation["key"] }

export const RUN_DISTANCES = [200, 400, 500, 800, 1000, 1500, 2000] as const
export const MAX_PLAN_ITEMS = 24

/** 1000 → "1 km", 500 → "500 m", 1500 → "1,5 km". */
export const runDetail = (m: number) => (m >= 1000 ? `${String(m / 1000).replace(".", ",")} km` : `${m} m`)

export const stationItem = (key: HyroxStation["key"]): PlanItem => {
  const s = HYROX_STATIONS.find((x) => x.key === key)!
  return { kind: "station", name: s.name, amount: s.amount, station: s.key }
}

/** Upplägget för ett färdigt format. */
export function hyroxPlan(format: HyroxFormat): PlanItem[] {
  const stations: PlanItem[] =
    format === "full"
      ? HYROX_STATIONS.map((s) => stationItem(s.key))
      : format === "half"
        ? HYROX_STATIONS.slice(0, 4).map((s) => stationItem(s.key))
        : (["sled_push", "wall_balls", "sled_push", "wall_balls"] as const).map((k) => ({ ...stationItem(k), amount: k === "wall_balls" ? "50 reps" : "50 m" }))
  return stations.flatMap((st) => [{ kind: "run", meters: 1000 } as PlanItem, st])
}

/** Delarna att ta tid på. Med Roxzone mäts växlingen före och efter varje station för sig. */
export function planSegments(plan: PlanItem[], division: HyroxDivision, roxzone = false): Segment[] {
  const out: Segment[] = []
  let run = 0
  for (const item of plan) {
    if (item.kind === "run") {
      run++
      out.push({ kind: "run", label: `Löpning ${run}`, detail: runDetail(item.meters), meters: item.meters })
      continue
    }
    const load = item.station ? HYROX_STATIONS.find((s) => s.key === item.station)?.load[division] : undefined
    if (roxzone) out.push({ kind: "roxzone", label: "Roxzone in" })
    out.push({ kind: "station", label: item.name.trim() || "Station", detail: [item.amount.trim(), load].filter(Boolean).join(" · ") || undefined })
    if (roxzone) out.push({ kind: "roxzone", label: "Roxzone ut" })
  }
  return out
}

/** Passets delar i ordning för ett färdigt format. */
export function hyroxSegments(format: HyroxFormat, division: HyroxDivision, roxzone = false): Segment[] {
  return planSegments(hyroxPlan(format), division, roxzone)
}

/** Flytta en del ett steg upp (−1) eller ned (+1). */
export function movePlanItem(plan: PlanItem[], index: number, dir: -1 | 1): PlanItem[] {
  const to = index + dir
  if (to < 0 || to >= plan.length) return plan
  const next = [...plan]
  ;[next[index], next[to]] = [next[to], next[index]]
  return next
}

/** Sparat upplägg från webbläsaren – rensar bort trasiga delar. */
export function sanitizePlan(raw: unknown): PlanItem[] | null {
  if (!Array.isArray(raw)) return null
  const keys = new Set(HYROX_STATIONS.map((s) => s.key))
  const items = raw.flatMap((x): PlanItem[] => {
    if (x && x.kind === "run" && Number.isFinite(x.meters) && x.meters > 0 && x.meters <= 10_000) return [{ kind: "run", meters: Math.round(x.meters) }]
    if (x && x.kind === "station" && typeof x.name === "string" && typeof x.amount === "string")
      return [{ kind: "station", name: x.name.slice(0, 40), amount: x.amount.slice(0, 30), ...(keys.has(x.station) ? { station: x.station } : {}) }]
    return []
  })
  return items.length ? items.slice(0, MAX_PLAN_ITEMS) : null
}

export type HyroxSummary = {
  totalSec: number
  runSec: number
  stationSec: number
  roxzoneSec: number
  runs: number
  /** Snittid per km löpning (efter distansen; utan distans räknas 1 km per löpning). */
  avgRunSec: number | null
  /** Löpningen som gick långsammast – visar var tröttheten slår till. */
  slowestRun: { label: string; sec: number } | null
  slowestStation: { label: string; sec: number } | null
  /** Skillnad mellan sista och första löpningen (positivt = tappade fart). */
  runFadeSec: number | null
}

/** Sammanfattning av ett genomfört pass: total, löpning, stationer, Roxzone. */
export function summarize(segments: Segment[], splitsSec: number[]): HyroxSummary {
  const done = segments.slice(0, splitsSec.length).map((s, i) => ({ ...s, sec: splitsSec[i] }))
  const sum = (k: SegmentKind) => done.filter((d) => d.kind === k).reduce((a, d) => a + d.sec, 0)
  const runs = done.filter((d) => d.kind === "run")
  const stations = done.filter((d) => d.kind === "station")
  const max = (xs: typeof done) => (xs.length ? xs.reduce((a, b) => (b.sec > a.sec ? b : a)) : null)
  const slowR = max(runs)
  const slowS = max(stations)
  return {
    totalSec: splitsSec.reduce((a, b) => a + b, 0),
    runSec: sum("run"),
    stationSec: sum("station"),
    roxzoneSec: sum("roxzone"),
    runs: runs.length,
    avgRunSec: runs.length ? Math.round(sum("run") / (runs.every((r) => r.meters) ? runs.reduce((a, r) => a + r.meters!, 0) / 1000 : runs.length)) : null,
    slowestRun: slowR ? { label: slowR.label, sec: slowR.sec } : null,
    slowestStation: slowS ? { label: slowS.label, sec: slowS.sec } : null,
    runFadeSec: runs.length >= 2 ? runs.at(-1)!.sec - runs[0].sec : null,
  }
}

/** 3725 → "1:02:05", 95 → "1:35". */
export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`
}
