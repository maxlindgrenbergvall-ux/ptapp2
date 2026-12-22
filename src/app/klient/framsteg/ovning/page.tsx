import { redirect } from "next/navigation"

/** v99: /klient/framsteg/ovning utan övning → Framsteg i stället för "Sidan finns inte". */
export default function ExerciseIndex() {
  redirect("/klient/framsteg")
}
