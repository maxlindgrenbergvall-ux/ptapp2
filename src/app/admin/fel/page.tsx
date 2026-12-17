import { Bug, Monitor, Smartphone } from "lucide-react"
import type { Metadata } from "next"

import { getAdminContext } from "@/lib/crm/auth"
import { groupErrors, recentErrors, type ErrorGroup } from "@/lib/errors/store"
import { isSupabaseEnabled } from "@/lib/supabase/config"
import { createSupabaseServerClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Fel" }

const DAYS = 7
const KIND: Record<ErrorGroup["kind"], string> = { render: "Sidan kraschade", error: "Fel i skript", rejection: "Ohanterat promise" }
const WHEN = new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Stockholm" })

/**
 * /admin/fel (v96): fel som användarna stött på, senaste veckan, grupperade per
 * fel (samma typ, meddelande och sida). Anonymt och tvättat – se src/lib/errors.
 * Behörigheten kontrolleras av adminlayouten och igen av RLS (is_admin()).
 */
export default async function ErrorsPage() {
  const ctx = await getAdminContext()
  if (!ctx) return null
  let groups: ErrorGroup[] = []
  let failed: string | null = null
  try {
    const rows = await recentErrors(DAYS, isSupabaseEnabled ? await createSupabaseServerClient() : undefined)
    groups = groupErrors(rows)
  } catch (e) {
    failed = e instanceof Error ? e.message : "okänt fel"
  }
  const total = groups.reduce((n, g) => n + g.count, 0)

  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-6 sm:px-6" data-testid="admin-errors">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
          <Bug className="size-5 text-primary" /> Fel
        </h1>
        <p className="text-sm text-muted-foreground">
          Krascher och skriptfel hos användarna de senaste {DAYS} dagarna. Anonymt: inga konton, e-postadresser, id:n eller nummer sparas.
        </p>
      </div>
      {failed ? (
        <p className="rounded-xl border border-destructive/40 p-4 text-sm">Felen kunde inte hämtas ({failed}). Är migreringen v96 körd?</p>
      ) : groups.length === 0 ? (
        <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground" data-testid="admin-errors-empty">
          Inga fel rapporterade den senaste veckan. 🎉
        </p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {groups.length} olika fel · {total} gånger totalt
          </p>
          <ul className="space-y-2">
            {groups.map((g) => (
              <li key={g.fingerprint} className="space-y-2 rounded-xl border bg-card p-4" data-testid="admin-error">
                <div className="flex items-start gap-3">
                  <span className="min-w-10 rounded-lg bg-destructive/10 px-2 py-1 text-center text-sm font-semibold tabular-nums text-destructive" title="Antal gånger">
                    {g.count}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-sm break-words" data-testid="admin-error-message">
                      {g.message}
                    </p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {KIND[g.kind]} · <span className="font-mono">{g.path}</span>
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span>Senast {WHEN.format(new Date(g.lastAt))}</span>
                  {g.count > 1 && <span>Först {WHEN.format(new Date(g.firstAt))}</span>}
                  <span className="flex items-center gap-1">
                    {g.platforms.some((p) => p !== "web") ? <Smartphone className="size-3" aria-hidden /> : <Monitor className="size-3" aria-hidden />}
                    {[...g.platforms.map((p) => ({ web: "Webb", ios: "iOS-appen", android: "Android-appen" })[p as "web"]), ...g.browsers].join(", ")}
                  </span>
                  {g.releases.length > 0 && <span>Version {g.releases.join(", ")}</span>}
                  {g.digest && <span className="font-mono">Kod {g.digest}</span>}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}
