"use client"

/**
 * Överdelen på /vantelista (v100): rubrik, formulär och tomten på snön.
 * Det mesta av trafiken kommer från Instagrams inbyggda webbläsare, så formuläret
 * ligger först och syns utan att man scrollar. Bara e-post – inget annat behövs.
 */
import { ArrowRight, Check, LoaderCircle, Share2 } from "lucide-react"
import Link from "next/link"
import * as React from "react"

import { SITE_URL } from "@/lib/site"
import { cn } from "@/lib/utils"
import { WAITLIST_PATH, waitlistEmail } from "@/lib/waitlist/schema"

import { Tomte } from "./tomte"
import "./waitlist.css"

const FOCUS = "outline-none focus-visible:ring-3 focus-visible:ring-[#f3f6ec] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e1a01]"

// Fasta värden (inga slumptal) så att servern och webbläsaren ritar samma snö.
const FLAKES = Array.from({ length: 26 }, (_, i) => {
  const r = (n: number) => ((Math.sin((i + 1) * 12.9898 * n) * 43758.5453) % 1 + 1) % 1
  const size = Math.round([4, 6, 9][i % 3] * (0.8 + 0.4 * r(1)))
  return {
    left: `${(r(2) * 100).toFixed(2)}%`,
    width: size,
    height: size,
    opacity: [0.18, 0.28, 0.42][i % 3],
    "--d": `${([15, 11, 8][i % 3] + 4 * r(3)).toFixed(1)}s`,
    "--w": `-${(16 * r(4)).toFixed(1)}s`,
    "--x": `${Math.round(60 * r(5) - 30)}px`,
  } as React.CSSProperties
})

export function WaitlistHero() {
  const [email, setEmail] = React.useState("")
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [joined, setJoined] = React.useState<string | null>(null)
  const [shared, setShared] = React.useState(false)
  const input = React.useRef<HTMLInputElement>(null)
  const doneTitle = React.useRef<HTMLHeadingElement>(null)

  React.useEffect(() => {
    if (joined) doneTitle.current?.focus({ preventScroll: true })
  }, [joined])

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (busy) return
    const parsed = waitlistEmail.safeParse(email)
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Skriv en giltig e-postadress")
      input.current?.focus()
      return
    }
    setBusy(true)
    setError(null)
    const q = new URLSearchParams(window.location.search)
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: parsed.data,
          website: new FormData(e.currentTarget).get("website") || undefined,
          referrer: document.referrer || undefined,
          utm_source: q.get("utm_source") ?? undefined,
          utm_medium: q.get("utm_medium") ?? undefined,
          utm_campaign: q.get("utm_campaign") ?? undefined,
        }),
        signal: AbortSignal.timeout(15_000),
      })
      if (res.ok) return setJoined(parsed.data)
      const json = (await res.json().catch(() => null)) as { error?: string } | null
      setError(json?.error ?? "Det gick inte att spara just nu. Försök igen om en stund.")
    } catch {
      setError("Ingen kontakt med servern. Kolla uppkopplingen och försök igen.")
    } finally {
      setBusy(false)
    }
  }

  const share = async () => {
    const url = `${SITE_URL}${WAITLIST_PATH}?utm_source=tips`
    try {
      if (navigator.share) return await navigator.share({ title: "Coavira", text: "Jag står på listan till Coavira. Skriv upp dig så får du 1 månad gratis Coavira+.", url })
      await navigator.clipboard.writeText(url)
      setShared(true)
    } catch {}
  }

  return (
    <section className="relative isolate overflow-hidden bg-[#0e1a01] text-[#f3f6ec]">
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
        {FLAKES.map((style, i) => (
          <span key={i} className="vl-flake" style={style} />
        ))}
      </div>

      <div className="mx-auto grid max-w-6xl px-5 pt-2 sm:px-8 sm:pt-7 lg:min-h-[640px] lg:grid-cols-[1.1fr_1fr] lg:items-center lg:gap-10 lg:pt-0">
        <div className="relative z-10 w-full max-w-lg lg:pb-24">
          {joined ? (
            <div className={cn("vl-in", "lg:min-h-[336px]")} data-testid="waitlist-done">
              <span className="grid size-12 place-items-center rounded-full bg-[#aced37] text-[#0e1a01]">
                <Check className="size-6" strokeWidth={3} aria-hidden />
              </span>
              <h1 ref={doneTitle} tabIndex={-1} className="mt-4 text-[2.6rem] leading-[1.02] font-extrabold tracking-[-0.04em] text-balance outline-none sm:text-6xl">
                Du står på listan!
              </h1>
              <p className="mt-4 text-lg leading-relaxed text-pretty text-[#d3dcc8]">
                Vi mejlar dig när appen släpps. Skapa ditt konto med <strong className="font-semibold break-all text-[#f3f6ec]">{joined}</strong>, så ligger din gratismånad redan där.
              </p>
              <button type="button" onClick={share} className={cn("mt-6 inline-flex h-13 items-center gap-2 rounded-full border border-[#f3f6ec]/25 px-6 font-semibold transition-colors hover:bg-[#f3f6ec]/10", FOCUS)}>
                <Share2 className="size-4.5" aria-hidden /> <span aria-live="polite">{shared ? "Länken är kopierad" : "Tipsa en träningskompis"}</span>
              </button>
            </div>
          ) : (
            <>
              <h1 className="text-[2.6rem] leading-[1.02] font-extrabold tracking-[-0.04em] text-balance sm:text-6xl lg:text-[4.25rem]">
                Ett starkare <span className="text-[#aced37]">2027</span> börjar här.
              </h1>
              <p className="mt-4 max-w-md text-lg leading-relaxed text-pretty text-[#d3dcc8]">
                Ställ dig på väntelistan så får du <strong className="font-semibold text-[#f3f6ec]">1 månad gratis Coavira+</strong> när appen släpps.
              </p>
              <form onSubmit={submit} noValidate className="mt-5" data-testid="waitlist-form">
                <label htmlFor="waitlist-email" className="text-sm font-medium">
                  Din e-post
                </label>
                <div className="mt-2 flex flex-col gap-2.5 sm:flex-row">
                  <input
                    ref={input}
                    id="waitlist-email"
                    name="email"
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={254}
                    placeholder="namn@exempel.se"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value)
                      if (error) setError(null)
                    }}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? "waitlist-error waitlist-consent" : "waitlist-consent"}
                    className={cn("h-13 w-full sm:h-14 min-w-0 shrink-0 rounded-full sm:flex-1 sm:shrink bg-[#f3f6ec] px-6 text-[17px] text-[#0e1a01] placeholder:text-[#5b6b52]", FOCUS, error && "ring-3 ring-[#ff8d7d]")}
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className={cn("inline-flex h-13 shrink-0 sm:h-14 items-center justify-center gap-2 rounded-full bg-[#aced37] px-7 text-[17px] font-bold text-[#0e1a01] transition-[background-color,transform] hover:bg-[#bdf551] active:scale-[0.98] disabled:opacity-80", FOCUS)}
                  >
                    {busy ? <LoaderCircle className="size-5 animate-spin" aria-hidden /> : null}
                    {busy ? "Sparar" : "Ställ mig på listan"}
                    {busy ? null : <ArrowRight className="size-5" aria-hidden />}
                  </button>
                </div>
                {/* Robotfälla: osynlig för människor och skärmläsare. */}
                <div aria-hidden className="absolute -left-[9999px] h-0 overflow-hidden">
                  <label>
                    Webbplats <input type="text" name="website" tabIndex={-1} autoComplete="off" />
                  </label>
                </div>
                <p role="alert" id="waitlist-error" className={cn("text-sm font-medium text-[#ffa99c]", error && "mt-3")}>
                  {error}
                </p>
                <p id="waitlist-consent" className="mt-2.5 text-[13px] leading-relaxed text-[#a9b89c]">
                  Vi mejlar dig bara om lanseringen och din gratismånad. Du kan ta bort dig när du vill.{" "}
                  <Link href="/integritet#vantelista" className={cn("rounded-sm underline underline-offset-3 hover:text-[#f3f6ec]", FOCUS)}>
                    Så hanterar vi din e-post
                  </Link>
                </p>
              </form>
            </>
          )}
        </div>
        <div className="relative z-10 mx-auto mt-8 -mb-2 w-[min(68vw,290px)] sm:mt-12 lg:mt-0 lg:-mb-1 lg:w-full lg:max-w-[440px] lg:self-end lg:pt-16">
          <Tomte done={Boolean(joined)} className="relative z-10 block w-full" />
        </div>
      </div>
      {/* Snökullen som tomten står på. */}
      <div aria-hidden className="relative -mt-10 h-16 lg:-mt-14 lg:h-20">
        <div className="absolute -inset-x-[10%] top-0 h-[200%] rounded-[50%_50%_0_0/100%_100%_0_0] bg-[#f3f6ec]" />
      </div>
    </section>
  )
}
