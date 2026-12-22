import { redirect } from "next/navigation"

/** v99: /klient/pass (t.ex. en gammal länk eller en avklippt passlänk) → Mina pass i stället för "Sidan finns inte". */
export default function PassIndex() {
  redirect("/klient/kalender")
}
