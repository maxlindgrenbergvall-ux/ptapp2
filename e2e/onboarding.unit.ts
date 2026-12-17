// Enhetstest för v96: "Kom igång" – tre steg som bockas av av det klienten faktiskt gjort.
//   npx tsx --tsconfig tsconfig.json e2e/onboarding.unit.ts
import { onboardingDone, onboardingSteps } from "@/lib/onboarding-steps"
import type { AppData } from "@/types/domain"

let failed = 0
const check = (cond: boolean, msg: string) => {
  console.log(cond ? "ok  " : "FAIL", msg)
  if (!cond) failed++
}

type Data = Pick<AppData, "goalProfiles" | "activeSplits" | "workouts">
const empty = (): Data => ({ goalProfiles: [], activeSplits: [], workouts: [] })
const state = (d: Data, id = "c1") => Object.fromEntries(onboardingSteps(d, id).map((s) => [s.key, s.done]))

// Ny klient: inget gjort.
const fresh = onboardingSteps(empty(), "c1")
check(fresh.map((s) => s.key).join() === "goals,plan,first", "tre steg i ordningen mål → upplägg → första passet")
check(fresh.every((s) => !s.done) && !onboardingDone(fresh), "ny klient: inget klart")
check(fresh[0].href === "/klient/intro" && fresh[1].href === "/klient/schema" && fresh[2].href.startsWith("#"), "varje steg leder rätt")

// Mål.
const goals = empty()
goals.goalProfiles = [{ clientId: "c1" } as AppData["goalProfiles"][number]]
check(state(goals).goals && !state(goals).plan, "mål satta: första steget klart")
check(!state(goals, "c2").goals, "en annan klients mål räknas inte")

// Upplägg: valt självt, eller pass som PT:n lagt in – men inte bara egna pass.
const split = empty()
split.activeSplits = [{ clientId: "c1" } as AppData["activeSplits"][number]]
check(state(split).plan, "valt upplägg: andra steget klart")
const fromPt = empty()
fromPt.workouts = [{ clientId: "c1", byClient: false, status: "planned" } as AppData["workouts"][number]]
check(state(fromPt).plan && !state(fromPt).first, "pass från PT:n räknas som upplägg (men inte som genomfört)")
const own = empty()
own.workouts = [{ clientId: "c1", byClient: true, status: "planned" } as AppData["workouts"][number]]
check(!state(own).plan, "ett eget planerat pass är inget upplägg")

// Första passet och allt klart.
const all = empty()
all.goalProfiles = goals.goalProfiles
all.activeSplits = split.activeSplits
all.workouts = [{ clientId: "c1", byClient: true, status: "completed" } as AppData["workouts"][number]]
check(state(all).first, "genomfört pass: tredje steget klart")
check(onboardingDone(onboardingSteps(all, "c1")), "allt klart: kortet försvinner")
const skipped = empty()
skipped.workouts = [{ clientId: "c1", byClient: false, status: "skipped" } as AppData["workouts"][number]]
check(!state(skipped).first, "ett hoppat pass räknas inte som första passet")

if (failed) process.exit(1)
