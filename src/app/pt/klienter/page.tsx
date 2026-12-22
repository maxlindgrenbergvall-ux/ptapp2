import { redirect } from "next/navigation"

/** v99: /pt/klienter → översikten, där klientlistan finns, i stället för "Sidan finns inte". */
export default function ClientsIndex() {
  redirect("/pt")
}
