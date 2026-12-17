/**
 * "Kom igång" på startsidan (v96): tre steg för en ny klient – mål, upplägg och
 * första passet. Varje steg bockas av automatiskt av det man faktiskt gjort, och
 * kortet försvinner när alla är klara. Inget att klicka "klar" på.
 */
import type { AppData, ID } from "@/types/domain"

export type StepKey = "goals" | "plan" | "first"
export type Step = { key: StepKey; done: boolean; title: string; hint: string; href: string }

export function onboardingSteps(data: Pick<AppData, "goalProfiles" | "activeSplits" | "workouts">, clientId: ID): Step[] {
  const goals = data.goalProfiles.some((g) => g.clientId === clientId)
  const mine = data.workouts.filter((w) => w.clientId === clientId)
  // Ett upplägg: valt själv, eller pass som en PT lagt in.
  const plan = data.activeSplits.some((s) => s.clientId === clientId) || mine.some((w) => !w.byClient)
  const first = mine.some((w) => w.status === "completed")
  return [
    { key: "goals", done: goals, title: "Sätt dina mål", hint: "Få ett personligt kalorimål och en prognos.", href: "/klient/intro" },
    { key: "plan", done: plan, title: "Välj ett upplägg", hint: "PPL, helkropp, löpning eller Hyrox – eller låt din PT lägga in passen.", href: "/klient/schema" },
    { key: "first", done: first, title: "Gör ditt första pass", hint: "Starta dagens pass eller logga ett eget – knappen finns här nedanför.", href: "#today-training-title" },
  ]
}

/** Klar när alla steg är gjorda. */
export const onboardingDone = (steps: Step[]) => steps.every((s) => s.done)
