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
export type Segment = { kind: SegmentKind; label: string; detail?: string }

/** Passets delar i ordning. Med Roxzone mäts växlingen före och efter varje station för sig. */
export function hyroxSegments(format: HyroxFormat, division: HyroxDivision, roxzone = false): Segment[] {
  const stations =
    format === "full"
      ? HYROX_STATIONS
      : format === "half"
        ? HYROX_STATIONS.slice(0, 4)
        : [HYROX_STATIONS[1], HYROX_STATIONS[7], HYROX_STATIONS[1], HYROX_STATIONS[7]].map((s) => (s.key === "wall_balls" ? { ...s, amount: "50 reps" } : { ...s, amount: "50 m" }))
  const out: Segment[] = []
  stations.forEach((s, i) => {
    out.push({ kind: "run", label: `Löpning ${i + 1}`, detail: "1 km" })
    if (roxzone) out.push({ kind: "roxzone", label: "Roxzone in" })
    const load = s.load[division]
    out.push({ kind: "station", label: s.name, detail: [s.amount, load].filter(Boolean).join(" · ") })
    if (roxzone) out.push({ kind: "roxzone", label: "Roxzone ut" })
  })
  return out
}

export type HyroxSummary = {
  totalSec: number
  runSec: number
  stationSec: number
  roxzoneSec: number
  runs: number
  /** Snittid per km löpning (1 km per löpning). */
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
    avgRunSec: runs.length ? Math.round(sum("run") / runs.length) : null,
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
