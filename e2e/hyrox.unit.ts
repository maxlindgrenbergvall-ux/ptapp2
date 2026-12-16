// Enhetstester för v93: Hyrox-formatet och hur det mäts.
//   npx tsx --tsconfig tsconfig.json e2e/hyrox.unit.ts
import { formatDuration, HYROX_STATIONS, hyroxPlan, hyroxSegments, movePlanItem, planSegments, runDetail, sanitizePlan, stationItem, summarize, type PlanItem } from "@/lib/hyrox"
import { SPLITS } from "@/lib/splits"

let failed = 0
const check = (ok: boolean, name: string, detail?: unknown) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === undefined ? "" : ` → ${JSON.stringify(detail)}`}`)
  if (!ok) failed++
}

check(HYROX_STATIONS.map((s) => s.name).join() === "SkiErg,Sled Push,Sled Pull,Burpee Broad Jumps,Rodd,Farmers Carry,Sandbag Lunges,Wall Balls", "åtta stationer i loppets ordning")
const full = hyroxSegments("full", "open_m")
check(full.length === 16 && full[0].kind === "run" && full[1].label === "SkiErg" && full.filter((s) => s.kind === "run").length === 8, "hel simulering: 8 × (1 km + station)")
check(full[3].detail === "50 m · 152 kg" && hyroxSegments("full", "open_w")[3].detail === "50 m · 102 kg", "vikter per division (Sled Push)", full[3])
check(hyroxSegments("full", "pro_m")[15].detail === "100 reps · 9 kg · 3 m", "Wall Balls Pro herr")
check(hyroxSegments("half", "open_m").length === 8, "halv simulering: 4 × (1 km + station)")
const cr = hyroxSegments("compromised", "open_w")
check(cr.length === 8 && cr[1].label === "Sled Push" && cr[3].label === "Wall Balls" && !!cr[3].detail?.startsWith("50 reps"), "compromised running: släde och wall balls växelvis", cr)
const rox = hyroxSegments("full", "open_m", true)
check(rox.length === 32 && rox[1].kind === "roxzone" && rox[3].kind === "roxzone", "Roxzone: in och ut runt varje station")

// Mätning: total, löpning, stationer, Roxzone, tapp i löpfart.
const segs = hyroxSegments("half", "open_m", true) // run, rox, station, rox × 4
const splits = [270, 20, 240, 15, 280, 25, 300, 20, 290, 20, 200, 15, 310, 30, 150, 10]
const sum = summarize(segs, splits)
check(sum.totalSec === splits.reduce((a, b) => a + b, 0), "totaltiden är summan av mellantiderna")
check(sum.runSec === 270 + 280 + 290 + 310 && sum.avgRunSec === 288 && sum.runs === 4, "löpning: total och snitt per km", sum)
check(sum.stationSec === 240 + 300 + 200 + 150 && sum.roxzoneSec === 20 + 15 + 25 + 20 + 20 + 15 + 30 + 10, "stationer och Roxzone var för sig", sum)
check(sum.slowestStation?.label === "Sled Push" && sum.slowestRun?.label === "Löpning 4" && sum.runFadeSec === 40, "var tiden försvann: långsammaste station och löpning, tapp i fart", sum)
check(summarize(segs, [100]).runs === 1 && summarize(segs, [100]).runFadeSec === null, "pågående pass: bara gjorda delar räknas")
check(formatDuration(5025) === "1:23:45" && formatDuration(95) === "1:35" && formatDuration(0) === "0:00", "tidsformat")

// v94: eget upplägg.
const own: PlanItem[] = [{ kind: "run", meters: 500 }, stationItem("sled_push"), { kind: "run", meters: 1500 }, { kind: "station", name: "Kettlebell swings", amount: "30 reps" }]
const ownSegs = planSegments(own, "pro_m", true)
check(ownSegs.length === 8 && ownSegs[0].detail === "500 m" && ownSegs[2].detail === "50 m · 202 kg" && ownSegs[4].detail === "1,5 km" && ownSegs[6].label === "Kettlebell swings" && ownSegs[6].detail === "30 reps", "eget upplägg: distanser, Hyrox-vikt och egen station", ownSegs)
check(runDetail(1000) === "1 km" && runDetail(400) === "400 m", "distanser i klartext")
const moved = movePlanItem(own, 1, -1)
check(moved[0].kind === "station" && moved[1].kind === "run" && movePlanItem(own, 0, -1) === own, "flytta delar")
check(hyroxPlan("full").length === 16 && JSON.stringify(planSegments(hyroxPlan("full"), "open_m")) === JSON.stringify(hyroxSegments("full", "open_m")), "färdiga format som upplägg")
const paced = summarize(planSegments(own, "open_m"), [150, 200, 450, 100])
check(paced.avgRunSec === 300, "snitt per km efter distansen (600 s på 2 km = 5:00/km)", paced)
check(sanitizePlan([{ kind: "run", meters: -1 }, { kind: "station", name: "X", amount: "1", station: "evil" }, "skräp"])?.length === 1 && sanitizePlan([{ kind: "station", name: "X", amount: "1", station: "evil" }])![0].kind === "station" && !("station" in sanitizePlan([{ kind: "station", name: "X", amount: "1", station: "evil" }])![0]), "sparat upplägg rensas")
check(sanitizePlan("nej") === null && sanitizePlan([]) === null, "trasigt sparat upplägg ignoreras")

// Upplägget kombinerar styrka och kondition.
const sc = SPLITS.find((s) => s.key === "hyrox_sc")
check(Boolean(sc) && sc!.categories?.includes("hyrox") === true && sc!.days.length === 3, "upplägget Hyrox Styrka + Kondition finns (3 pass)")
check(sc!.days.every((d) => d.exercises.some((e) => !e.trackingType) || d.exercises.some((e) => e.trackingType === "running")) && sc!.days.every((d) => d.exercises.some((e) => e.trackingType === "conditioning")), "varje pass blandar styrka/löpning med stationer")

console.log(failed ? `\n${failed} FEL` : "\nalla Hyrox-tester gick igenom")
process.exit(failed ? 1 : 0)
