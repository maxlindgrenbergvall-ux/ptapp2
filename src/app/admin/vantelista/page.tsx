import { ListChecks } from "lucide-react"
import type { Metadata } from "next"

import { WaitlistAdmin } from "@/components/waitlist/waitlist-admin"
import { getAdminContext } from "@/lib/crm/auth"
import { sourceLabel, type WaitlistRow } from "@/lib/waitlist/schema"
import { countWaitlistViews, listWaitlist } from "@/lib/waitlist/store"

export const metadata: Metadata = { title: "Väntelista" }

/** /admin/vantelista (v100): vilka som skrivit upp sig, varifrån de kom, och export inför lanseringsmejlet. */
export default async function WaitlistAdminPage() {
  if (!(await getAdminContext())) return null
  let rows: WaitlistRow[] = []
  let views: number | null = null
  let failed: string | null = null
  try {
    ;[rows, views] = await Promise.all([listWaitlist(), countWaitlistViews()])
  } catch (e) {
    failed = e instanceof Error ? e.message : "okänt fel"
  }
  const week = new Date()
  week.setDate(week.getDate() - 7)
  const sources = new Map<string, number>()
  for (const r of rows) sources.set(sourceLabel(r), (sources.get(sourceLabel(r)) ?? 0) + 1)
  const stats = [
    { label: "Sidvisningar", value: views ?? "–" },
    { label: "På listan", value: rows.length },
    { label: "Senaste 7 dagarna", value: rows.filter((r) => new Date(r.created_at) >= week).length },
    { label: "Har skapat konto", value: rows.filter((r) => r.claimed_at).length },
  ]
  return (
    <div className="mx-auto max-w-3xl space-y-5" data-testid="admin-waitlist">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
          <ListChecks className="size-5 text-primary" /> Väntelista
        </h1>
        <p className="text-sm text-muted-foreground">Alla som skrivit upp sig på coavira.fit/vantelista. Inga mejl skickas automatiskt.</p>
      </div>
      {failed ? (
        <p className="rounded-xl border border-destructive/40 p-4 text-sm">Listan kunde inte hämtas ({failed}). Är migreringen v100 körd?</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
            {stats.map((s) => (
              <div key={s.label} className="flex flex-col-reverse justify-end rounded-xl border bg-card p-3 sm:p-4">
                <dt className="text-xs text-muted-foreground sm:text-sm">{s.label}</dt>
                <dd className="text-2xl font-semibold tabular-nums">{s.value}</dd>
              </div>
            ))}
          </dl>
          {rows.length === 0 ? (
            <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Ingen har skrivit upp sig än. Lägg länken coavira.fit/vantelista i Instagram-bion.</p>
          ) : (
            <>
              <p className="text-sm text-muted-foreground">
                {[...sources].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([s, n]) => `${s} ${n}`).join(" · ")}
              </p>
              <WaitlistAdmin rows={rows} />
            </>
          )}
        </>
      )}
    </div>
  )
}
