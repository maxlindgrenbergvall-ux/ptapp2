"use client"

/**
 * Röd varning överst i adminpanelen (v83) när Dev Helpers senaste
 * säkerhetskontroll misslyckades. Försvinner av sig själv när en körning går
 * igenom. Bara med Supabase (admin_security_status kräver is_admin).
 */
import { ShieldAlert } from "lucide-react"
import * as React from "react"

import { getSupabase } from "@/lib/supabase/client"
import { isSupabaseEnabled } from "@/lib/supabase/config"

type Status = {
  status: "pass" | "fail"
  checks: { name: string; status: string; detail?: string }[]
  run_url: string | null
  created_at: string
  failing_since: string | null
}

const when = (iso: string) => new Date(iso).toLocaleString("sv-SE", { dateStyle: "medium", timeStyle: "short" })

export function SecurityBanner() {
  const [s, setS] = React.useState<Status | null>(null)
  React.useEffect(() => {
    if (!isSupabaseEnabled) return
    let cancelled = false
    void getSupabase()
      .rpc("admin_security_status")
      .then(({ data, error }) => {
        if (!cancelled && !error) setS((data as Status | null) ?? null)
      })
    return () => {
      cancelled = true
    }
  }, [])
  if (!s || s.status !== "fail") return null
  const failed = s.checks.filter((c) => c.status === "fail")
  return (
    <div role="alert" className="border-b border-[#f87171]/40 bg-[#f87171]/10 text-sm text-[#fecaca]" data-testid="security-banner">
      <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 sm:px-6">
        <ShieldAlert className="size-4 shrink-0 text-[#f87171]" />
        <strong className="font-semibold text-[#f87171]">Säkerhetskontrollen misslyckades</strong>
        <span>
          {failed.length ? failed.map((c) => c.name).join(", ") : "Se körningen"}
          {s.failing_since && ` · sedan ${when(s.failing_since)}`}
        </span>
        {s.run_url && (
          <a href={s.run_url} target="_blank" rel="noopener noreferrer" className="ml-auto font-medium underline underline-offset-4 hover:text-white">
            Öppna körningen
          </a>
        )}
      </div>
    </div>
  )
}
