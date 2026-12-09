import type { Metadata } from "next"

import { AuthCard } from "@/components/auth/auth-card"
import { HealthDisclaimerContent } from "@/components/legal/health-disclaimer-content"

export const metadata: Metadata = { title: "Hälsa & ansvar" }

// OBS: Utkast (v89). Ska granskas juridiskt innan lansering.
export default function HealthDisclaimerPage() {
  return (
    <AuthCard title="Hälsa & ansvar" description="Om kalorimål, viktnedgång och prognoser i Coavira.">
      <HealthDisclaimerContent />
    </AuthCard>
  )
}
