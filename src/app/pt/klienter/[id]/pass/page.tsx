import { redirect } from "next/navigation"

/** v99: /pt/klienter/<id>/pass utan pass → klientens sida i stället för "Sidan finns inte". */
export default async function ClientPassIndex({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  redirect(`/pt/klienter/${encodeURIComponent(id)}`)
}
