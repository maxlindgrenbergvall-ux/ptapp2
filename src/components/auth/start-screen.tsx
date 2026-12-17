"use client"

/**
 * Kom igång (v88): två tydliga val – "Jag tränar" och "Jag är PT". Knappen man
 * trycker på glider upp och blir panelens rubrik; klientpanelen har Apple,
 * Google och e-post, PT-panelen loggar in direkt (e-post och lösenord) och
 * leder vidare till "Skapa PT-konto". Bildspelet byter till PT-kort i
 * PT-panelen.
 *
 * Enheten minns senaste valet (src/lib/start-role.ts) och öppnar den panelen
 * direkt nästa gång – tillbakapilen leder alltid till de två valen. Valet
 * ligger också i adressen (?som=pt / ?som=klient), så att telefonens
 * bakåtknapp fungerar och man kan länka direkt till PT-panelen.
 */
import { AnimatePresence, LayoutGroup, motion, MotionConfig } from "framer-motion"
import { ArrowLeft, ArrowRight, CalendarCheck, ClipboardList, CreditCard, Dumbbell, Receipt } from "lucide-react"
import Link from "next/link"
import * as React from "react"

import { PtLoginFields } from "@/components/auth/pt-login-form"
import { SocialButtons } from "@/components/auth/social-buttons"
import { StartSlideshow } from "@/components/auth/start-slideshow"
import { BrandMark } from "@/components/brand"
import { EASE } from "@/components/flow/motion"
import { ReferralBanner } from "@/components/plus/referral-banner"
import { Button } from "@/components/ui/button"
import { BRAND } from "@/lib/brand"
import { forgetStartPanel, readStartRole, readStartRoleToOpen, rememberStartRole, START_REMEMBERED_CLASS, type StartRole } from "@/lib/start-role"
import { cn } from "@/lib/utils"

type View = "choose" | StartRole

const PARAM = "som"
const toParam: Record<StartRole, string> = { client: "klient", pt: "pt" }
const fromParam = (v: string | null): StartRole | null => (v === "pt" ? "pt" : v === "klient" ? "client" : null)

const ROLES: Record<StartRole, { label: string; hint: string; Icon: typeof Dumbbell }> = {
  client: { label: "Jag tränar", hint: "Pass, kost och progress", Icon: Dumbbell },
  pt: { label: "Jag är PT", hint: "Logga in eller skapa konto", Icon: ClipboardList },
}

export function StartScreen({ children, footer }: { children?: React.ReactNode; footer?: React.ReactNode }) {
  const [view, setView] = React.useState<View>("choose")
  const [ready, setReady] = React.useState(false)
  const [last, setLast] = React.useState<StartRole | null>(null)
  const pushed = React.useRef(false)

  // Startläge: adressen (?som=pt) går före minnet.
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const fromUrl = fromParam(params.get(PARAM))
    const remembered = readStartRole()
    // v96: en inbjudningslänk (vänkod eller PT-kod) gäller den som tränar – öppna den panelen
    // direkt, så att man ser att koden följer med i stället för att landa på valen.
    const invited = params.has("ref") || params.has("ptkod") ? ("client" as const) : null
    const start = fromUrl ?? invited ?? readStartRoleToOpen()
    // eslint-disable-next-line react-hooks/set-state-in-effect -- läser localStorage/adressen efter hydreringen
    setLast(remembered)
    if (start) {
      setView(start)
      if (!fromUrl) window.history.replaceState({ ...window.history.state, startRole: start }, "", withParam(start))
    }
    setReady(true)
    document.documentElement.classList.remove(START_REMEMBERED_CLASS)
    const onPop = () => {
      const r = fromParam(new URLSearchParams(window.location.search).get(PARAM))
      pushed.current = false
      if (!r) forgetStartPanel()
      setView(r ?? "choose")
    }
    window.addEventListener("popstate", onPop)
    return () => window.removeEventListener("popstate", onPop)
  }, [])

  const choose = (role: StartRole) => {
    rememberStartRole(role)
    setLast(role)
    setView(role)
    window.history.pushState({ ...window.history.state, startRole: role }, "", withParam(role))
    pushed.current = true
    navigator.vibrate?.(8)
  }
  // v89: pilen visar valet direkt och glömmer att panelen ska öppnas av sig själv.
  const back = () => {
    forgetStartPanel()
    setView("choose")
    if (pushed.current) {
      pushed.current = false
      return window.history.back()
    }
    window.history.replaceState({ ...window.history.state, startRole: null }, "", withParam(null))
  }

  const audience = view === "pt" ? "pt" : "client"
  return (
    <MotionConfig reducedMotion="user">
      <main
        className="mx-auto flex min-h-svh w-full max-w-sm flex-col overflow-x-clip px-5 pt-[calc(var(--safe-top)+1.25rem)] pb-[calc(var(--safe-bottom)+2rem)]"
        data-start-screen
        data-ready={ready || undefined}
        data-view={view}
      >
        <LayoutGroup>
        <section className="flex flex-1 flex-col justify-center gap-4">
          <div className="flex h-11 items-center gap-2.5">
            <AnimatePresence initial={false}>
              {view !== "choose" && (
                <motion.button
                  key="back"
                  type="button"
                  onClick={back}
                  aria-label="Tillbaka till valen"
                  initial={{ opacity: 0, width: 0, marginRight: -10 }}
                  animate={{ opacity: 1, width: 40, marginRight: 0 }}
                  exit={{ opacity: 0, width: 0, marginRight: -10 }}
                  transition={{ duration: 0.3, ease: EASE }}
                  className="-ml-2 flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-full text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                  data-testid="start-back"
                >
                  <ArrowLeft className="size-5 shrink-0" />
                </motion.button>
              )}
            </AnimatePresence>
            <Link href="/" aria-label={`${BRAND.name} – till startsidan`} className="block w-fit shrink-0">
              <BrandMark size="md" />
            </Link>
            <h1 className="text-lg font-bold tracking-tight">{BRAND.name}</h1>
            {view !== "choose" && <RolePill role={view} />}
          </div>

          {/* Klient: bildspelet (mindre när panelen är öppen). PT: en kort rubrik – formuläret ska få plats. */}
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={audience} initial={{ opacity: 0, filter: "blur(6px)" }} animate={{ opacity: 1, filter: "blur(0px)" }} exit={{ opacity: 0, filter: "blur(6px)" }} transition={{ duration: 0.28, ease: EASE }}>
              {audience === "pt" ? <PtHero /> : <StartSlideshow compact={view === "client"} />}
            </motion.div>
          </AnimatePresence>

          <AnimatePresence mode="popLayout" initial={false}>
            {view === "choose" ? (
              <motion.div key="choose" className="space-y-3" exit={{ opacity: 0, transition: { duration: 0.15 } }} data-testid="start-choose">
                <RoleButton role="client" primary last={last === "client"} onClick={() => choose("client")} />
                <RoleButton role="pt" last={last === "pt"} onClick={() => choose("pt")} />
              </motion.div>
            ) : (
              <motion.div
                key={view}
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0, transition: { delay: 0.12, duration: 0.4, ease: EASE } }}
                exit={{ opacity: 0, y: 10, transition: { duration: 0.15 } }}
                data-testid={`start-panel-${view}`}
              >
                {view === "client" ? <ClientPanel /> : <PtPanel />}
              </motion.div>
            )}
          </AnimatePresence>

          {children}
        </section>
        </LayoutGroup>
        {footer && <footer className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-6 text-xs text-muted-foreground">{footer}</footer>}
      </main>
    </MotionConfig>
  )
}

function withParam(role: StartRole | null) {
  const url = new URL(window.location.href)
  if (role) url.searchParams.set(PARAM, toParam[role])
  else url.searchParams.delete(PARAM)
  return url.pathname + url.search + url.hash
}

/** En av de två stora knapparna. Klienternas är fylld, PT:ns ett glaskort med accentkant. */
function RoleButton({ role, primary = false, last, onClick }: { role: StartRole; primary?: boolean; last: boolean; onClick: () => void }) {
  const { label, hint, Icon } = ROLES[role]
  return (
    <motion.button
      type="button"
      layoutId={`role-${role}`}
      onClick={onClick}
      whileTap={{ scale: 0.97 }}
      transition={{ layout: { duration: 0.42, ease: EASE } }}
      data-testid={`start-role-${role}`}
      className={cn(
        "group relative flex w-full items-center gap-3.5 overflow-hidden rounded-2xl px-4 py-3.5 text-left outline-none focus-visible:ring-[3px] focus-visible:ring-ring/60",
        primary
          ? "bg-primary text-primary-foreground shadow-[0_10px_30px_-10px_rgba(132,204,22,0.65)]"
          : "border border-primary/25 bg-card/70 text-foreground shadow-card backdrop-blur-md hover:border-primary/50"
      )}
    >
      {/* Ljusstrimma som sveper över knappen ibland – diskret, och aldrig vid "minska rörelse". */}
      <span aria-hidden className={cn("start-sheen pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 skew-x-[-20deg]", primary ? "bg-white/25" : "bg-primary/10")} />
      <motion.span layoutId={`role-${role}-icon`} className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl", primary ? "bg-primary-foreground/12" : "bg-primary/15 text-primary")}>
        <Icon className="size-5" aria-hidden />
      </motion.span>
      <span className="min-w-0 flex-1">
        <motion.span layoutId={`role-${role}-label`} className="flex items-center gap-2 text-[1.05rem] leading-tight font-semibold">
          {label}
          {last && <span className={cn("rounded-full px-1.5 py-px text-[10px] font-semibold tracking-wide uppercase", primary ? "bg-primary-foreground/15" : "bg-primary/15 text-primary")}>Senast</span>}
        </motion.span>
        <span className={cn("mt-0.5 block truncate text-[0.8rem]", primary ? "text-primary-foreground/85" : "text-muted-foreground")}>{hint}</span>
      </span>
      <ArrowRight className="size-5 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden />
    </motion.button>
  )
}

/** Knappen man tryckte på, krympt till en etikett uppe till höger. */
function RolePill({ role }: { role: StartRole }) {
  const { label, Icon } = ROLES[role]
  return (
    <motion.div
      layoutId={`role-${role}`}
      transition={{ layout: { duration: 0.45, ease: EASE } }}
      className="ml-auto flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 py-1 pr-3.5 pl-1"
      data-testid="start-role-pill"
    >
      <motion.span layoutId={`role-${role}-icon`} className="flex size-7 items-center justify-center rounded-full bg-primary text-primary-foreground">
        <Icon className="size-3.5" aria-hidden />
      </motion.span>
      <motion.span layoutId={`role-${role}-label`} className="text-sm font-semibold whitespace-nowrap text-primary">
        {label}
      </motion.span>
    </motion.div>
  )
}

const PT_PERKS = [
  { Icon: CalendarCheck, label: "Schema" },
  { Icon: CreditCard, label: "Betalningar" },
  { Icon: Receipt, label: "Friskvård" },
]

/** PT-panelens rubrik: kort, så att inloggningen får plats utan att scrolla. */
function PtHero() {
  return (
    <div className="relative space-y-3 py-2 [@media(max-height:720px)]:space-y-2 [@media(max-height:720px)]:py-0" data-testid="start-pt-hero">
      <div aria-hidden className="pointer-events-none absolute -inset-x-10 -top-16 -z-10 h-56 bg-[radial-gradient(55%_60%_at_30%_40%,rgba(132,204,22,0.18),transparent_70%)]" />
      <h2 className="text-[1.9rem] leading-[1.08] font-bold tracking-tight [@media(max-height:720px)]:text-[1.6rem]">
        Välkommen,
        <br />
        <span className="text-primary">coach.</span>
      </h2>
      <p className="text-[0.95rem] text-muted-foreground">Dina klienter, pass och betalningar – där du lämnade dem.</p>
      <ul className="flex flex-wrap gap-2 [@media(max-height:720px)]:hidden">
        {PT_PERKS.map(({ Icon, label }, i) => (
          <motion.li
            key={label}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0, transition: { delay: 0.18 + i * 0.06, duration: 0.3, ease: EASE } }}
            className="flex items-center gap-1.5 rounded-full border border-border/70 bg-card/60 px-2.5 py-1 text-xs text-muted-foreground"
          >
            <Icon className="size-3.5 text-primary" aria-hidden /> {label}
          </motion.li>
        ))}
      </ul>
    </div>
  )
}

function ClientPanel() {
  return (
    <div className="space-y-3">
      <ReferralBanner />
      <SocialButtons />
      <Button asChild size="lg" className="h-12 w-full rounded-xl text-base font-semibold">
        <Link href="/registrera">Registrera dig med e-post</Link>
      </Button>
      <p className="pt-1 text-center text-sm text-muted-foreground">
        Har du redan ett konto?{" "}
        <Link href="/logga-in" className="font-medium text-foreground underline underline-offset-4">
          Logga in
        </Link>
      </p>
    </div>
  )
}

function PtPanel() {
  return (
    <div className="space-y-5">
      <PtLoginFields idPrefix="start-pt-" />
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        Ny som PT?
        <span className="h-px flex-1 bg-border" />
      </div>
      <Button asChild variant="outline" size="lg" className="h-12 w-full rounded-xl border-primary/30 text-base font-semibold hover:border-primary/60">
        <Link href="/bli-pt" data-testid="start-pt-create">
          Skapa PT-konto <ArrowRight />
        </Link>
      </Button>
    </div>
  )
}
