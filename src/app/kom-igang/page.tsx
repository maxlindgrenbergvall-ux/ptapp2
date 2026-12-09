import type { Metadata } from "next"

import { KnownStart } from "@/components/auth/known-start"
import { StartScreen } from "@/components/auth/start-screen"
import { StartSplash } from "@/components/start-splash"
import { KNOWN_SCRIPT } from "@/lib/known-account"
import { START_ROLE_SCRIPT } from "@/lib/start-role"
import { PRIVACY_URL, TERMS_URL } from "@/lib/legal"
import { isSupabaseEnabled, SUPABASE_KEY, SUPABASE_URL } from "@/lib/supabase/config"

export const metadata: Metadata = { title: "Kom igång" }

/**
 * Kom igång: två val (v88) – "Jag tränar" (Apple, Google, e-post) och "Jag är PT"
 * (inloggning direkt + Skapa PT-konto). Se components/auth/start-screen.tsx.
 * Landningssidan (/) och appen (iOS/Android) leder hit. PT:er skapar konto via /bli-pt (v76); tidigare skapades PT-konton av
 * Coavira och loggar in via PT-inloggningen. Inloggade skickas vidare av proxy.ts.
 */
export default function GetStarted() {
  return (
    <>
      {/* v71: i mobilappen – laddningsskärmen över inloggningen medan appen förladdas. */}
      <StartSplash />
      {/* v80: känd enhet – dölj startsidan innan den målas ("Välkommen tillbaka" tar över). */}
      <script dangerouslySetInnerHTML={{ __html: KNOWN_SCRIPT }} />
      <KnownStart>
        <StartDefault />
      </KnownStart>
    </>
  )
}

function StartDefault() {
  return (
    <>
      {/* v88: senaste rollen (PT/klient) läses före första målningen. */}
      <script dangerouslySetInnerHTML={{ __html: START_ROLE_SCRIPT }} />
      <StartScreen
        footer={
        <>
          <a href={PRIVACY_URL} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">
            Integritet
          </a>
          <span aria-hidden className="text-muted-foreground/40">·</span>
          <a href={TERMS_URL} target="_blank" rel="noopener noreferrer" className="underline-offset-4 hover:underline">
            Villkor
          </a>
        </>
        }
      >
        {!isSupabaseEnabled && (
          <p className="rounded-xl bg-muted/50 px-3 py-2 text-center text-xs text-muted-foreground">
            Demoläge: inga riktiga konton skapas.
            <span className="sr-only">
              {/* Hjälp vid felsökning: vilka Supabase-uppgifter saknades när appen byggdes? */}
              Saknas vid bygget: {[!SUPABASE_URL && "Supabase-URL", !SUPABASE_KEY && "publik nyckel"].filter(Boolean).join(" och ")}.
            </span>
          </p>
        )}
      </StartScreen>
    </>
  )
}
