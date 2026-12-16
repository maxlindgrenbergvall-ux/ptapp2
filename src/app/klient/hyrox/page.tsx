import type { Metadata } from "next"

import { HyroxTimer } from "@/components/hyrox/hyrox-timer"
import { SettingsHeader } from "@/components/settings/settings-page"

export const metadata: Metadata = { title: "Hyrox-tidtagning" }

/** v93: Hyrox mäts på tid – total, mellantider per löpning och station, och Roxzone. */
export default function HyroxPage() {
  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <SettingsHeader title="Hyrox-tidtagning" description="Hyrox mäts på tid. Tryck Klar efter varje löpning och station – då ser du var tiden går." />
      <HyroxTimer />
    </div>
  )
}
