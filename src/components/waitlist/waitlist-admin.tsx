"use client"

import { Download, Trash2 } from "lucide-react"
import { useRouter } from "next/navigation"
import * as React from "react"
import { toast } from "sonner"

import { confirmDialog } from "@/components/ui/confirm"
import { sourceLabel, type WaitlistRow } from "@/lib/waitlist/schema"

const WHEN = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Stockholm" })
const SHOWN = 200

/** Listan i admin: sök, exportera och ta bort. */
export function WaitlistAdmin({ rows }: { rows: WaitlistRow[] }) {
  const router = useRouter()
  const [query, setQuery] = React.useState("")
  const [busy, setBusy] = React.useState<string | null>(null)
  const hits = rows.filter((r) => r.email.includes(query.trim().toLowerCase()))

  const remove = async (row: WaitlistRow) => {
    if (!(await confirmDialog({ title: "Ta bort från väntelistan?", description: `${row.email} får inget lanseringsmejl${row.claimed_at ? "." : " och ingen gratismånad."}`, confirmLabel: "Ta bort", destructive: true }))) return
    setBusy(row.id)
    const res = await fetch(`/api/admin/waitlist?id=${row.id}`, { method: "DELETE" }).catch(() => null)
    setBusy(null)
    if (!res?.ok) return void toast.error("Kunde inte ta bort. Försök igen.")
    toast.success("Borttagen från listan")
    router.refresh()
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Sök e-post"
          aria-label="Sök e-post"
          className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
        />
        {/* Vanlig länk: webbläsaren laddar ner filen. */}
        <a href="/api/admin/waitlist" download className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Download className="size-4" aria-hidden /> Exportera
        </a>
      </div>
      <ul className="divide-y divide-border rounded-xl border bg-card" data-testid="waitlist-rows">
        {hits.slice(0, SHOWN).map((r) => (
          <li key={r.id} className="flex items-center gap-3 py-2 pr-2 pl-4">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{r.email}</p>
              <p className="truncate text-xs text-muted-foreground">
                {WHEN.format(new Date(r.created_at))} · {sourceLabel(r)}
                {r.utm_campaign ? ` · ${r.utm_campaign}` : ""}
              </p>
            </div>
            {r.claimed_at && <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">Har konto</span>}
            <button
              type="button"
              onClick={() => remove(r)}
              disabled={busy === r.id}
              aria-label={`Ta bort ${r.email}`}
              className="grid size-10 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              <Trash2 className="size-4" aria-hidden />
            </button>
          </li>
        ))}
        {hits.length === 0 && <li className="p-6 text-center text-sm text-muted-foreground">Ingen träff.</li>}
      </ul>
      {hits.length > SHOWN && <p className="text-xs text-muted-foreground">Visar de {SHOWN} senaste av {hits.length}. Alla finns med i exporten.</p>}
    </div>
  )
}
