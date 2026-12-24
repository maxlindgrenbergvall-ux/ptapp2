import { ChartLine, ChefHat, FileDown, MoonStar } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"

import { BrandMark } from "@/components/brand"
import { CookieSettingsButton } from "@/components/cookie-banner"
import { LandingTracker } from "@/components/landing/landing-tracker"
import { WaitlistHero } from "@/components/waitlist/waitlist-hero"
import { BRAND } from "@/lib/brand"
import { SITE_URL } from "@/lib/site"
import { WAITLIST_PATH } from "@/lib/waitlist/schema"

const TITLE = "Väntelistan – 1 månad gratis Coavira+"
const DESCRIPTION = "Ställ dig på väntelistan till Coavira, appen för träning och kost med din PT. Du får 1 månad gratis Coavira+ när appen släpps."

export const metadata: Metadata = {
  title: { absolute: `${TITLE} · ${BRAND.name}` },
  description: DESCRIPTION,
  alternates: { canonical: `${SITE_URL}${WAITLIST_PATH}` },
  openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}${WAITLIST_PATH}`, siteName: BRAND.name, type: "website", locale: "sv_SE", images: [{ url: "/og-vantelista.jpg", width: 1200, height: 630, alt: "Ett starkare 2027. 1 månad gratis Coavira+." }] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: ["/og-vantelista.jpg"] },
}

/** Det Coavira+ låser upp – samma lista som i appen (src/lib/plus.ts). */
const PLUS = [
  { Icon: ChefHat, title: "Receptbanken", text: "Coaviras egna recept, klara att lägga in i din dag." },
  { Icon: MoonStar, title: "Sömntracking", text: "Följ sömnen bredvid träningen och kosten." },
  { Icon: ChartLine, title: "Hela din historik", text: "Se allt du loggat, inte bara de senaste 30 dagarna." },
  { Icon: FileDown, title: "Export", text: "Ladda ner träning och kost som en fil." },
]

const FAQ = [
  { q: "Hur får jag min gratismånad?", a: "Skapa ett konto i appen med samma e-post som du skriver här. Månaden läggs in av sig själv när kontot är klart. Loggar du in med Apple: välj att dela din e-post, annars kan vi inte se att det är du." },
  { q: "Börjar det kosta något efteråt?", a: "Nej. Du lämnar inget kort, och Coavira+ avslutas av sig självt efter månaden. Appen kan du fortsätta använda gratis." },
  { q: "När släpps appen?", a: "Vi har inget datum att lova än. Du som står på listan får ett mejl när den går att ladda ner." },
  { q: "Hur tar jag bort mig från listan?", a: `Mejla ${BRAND.contactEmail}, så tar vi bort din adress.` },
]

/** /vantelista (v100): fristående kampanjsida, dit länken i Instagram-bion leder. Startsidan är orörd. */
export default function WaitlistPage() {
  return (
    <div className="min-h-svh overflow-x-clip bg-[#f3f6ec] font-sans text-[#0e1a01] [color-scheme:light]">
      <header className="bg-[#0e1a01] pt-[var(--safe-top)] text-[#f3f6ec]">
        <div className="mx-auto flex h-16 max-w-6xl items-center px-5 sm:px-8">
          {/* Ingen länk: kampanjsidan har bara en väg vidare, formuläret. */}
          <p className="inline-flex items-center gap-2.5 text-lg font-semibold tracking-tight">
            <BrandMark className="bg-[#aced37] text-[#0e1a01]" />
            {BRAND.name}
          </p>
        </div>
      </header>
      <main id="innehall">
        <WaitlistHero />
        <section aria-labelledby="plus-title" className="mx-auto max-w-6xl px-5 pt-12 pb-14 sm:px-8 sm:pt-16 lg:grid lg:grid-cols-[1fr_1.4fr] lg:gap-16 lg:pb-20">
          <div>
            <h2 id="plus-title" className="text-3xl font-extrabold tracking-[-0.035em] sm:text-4xl">
              Det här ingår i Coavira+
            </h2>
            <p className="mt-3 max-w-sm text-[17px] leading-relaxed text-pretty text-[#46553d]">
              Träningspass, kostlogg, bokningar och chatt med din PT är gratis för alla. Med Coavira+ får du också:
            </p>
          </div>
          <ul className="mt-8 grid gap-x-10 gap-y-7 sm:grid-cols-2 lg:mt-1">
            {PLUS.map(({ Icon, title, text }) => (
              <li key={title} className="flex gap-4">
                <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#0e1a01] text-[#aced37]">
                  <Icon className="size-5.5" aria-hidden />
                </span>
                <div>
                  <h3 className="text-lg font-bold tracking-tight">{title}</h3>
                  <p className="mt-0.5 leading-relaxed text-pretty text-[#46553d]">{text}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="faq-title" className="mx-auto max-w-6xl border-t border-[#0e1a01]/12 px-5 py-14 sm:px-8 lg:grid lg:grid-cols-[1fr_1.4fr] lg:gap-16 lg:py-20">
          <h2 id="faq-title" className="text-3xl font-extrabold tracking-[-0.035em] sm:text-4xl">
            Bra att veta
          </h2>
          <dl className="mt-8 space-y-7 lg:mt-1">
            {FAQ.map(({ q, a }) => (
              <div key={q}>
                <dt className="text-lg font-bold tracking-tight">{q}</dt>
                <dd className="mt-1 max-w-xl leading-relaxed text-pretty text-[#46553d]">{a}</dd>
              </div>
            ))}
          </dl>
        </section>
      </main>
      <footer className="border-t border-[#0e1a01]/12 pt-7 pb-[calc(2rem+var(--safe-bottom))] text-sm text-[#46553d]">
        <div className="mx-auto flex max-w-6xl px-5 sm:px-8 flex-wrap items-center gap-x-6 gap-y-1">
          <p className="mr-auto py-2">
            {BRAND.legalName} · Org.nr {BRAND.orgNumber}
          </p>
          {[
            { href: "/integritet", label: "Integritet" },
            { href: "/villkor", label: "Villkor" },
            { href: "/support", label: "Support" },
          ].map((l) => (
            <Link key={l.href} href={l.href} className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">
              {l.label}
            </Link>
          ))}
          <CookieSettingsButton className="inline-flex min-h-11 items-center underline-offset-4 hover:underline" />
        </div>
      </footer>
      <LandingTracker />
    </div>
  )
}
