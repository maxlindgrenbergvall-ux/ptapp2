import Link from "next/link"

import { BRAND, COMPANY_LINE } from "@/lib/brand"
import { MIN_KCAL } from "@/lib/goals/metabolism"

const H = ({ children }: { children: React.ReactNode }) => <h2 className="pt-2 text-base font-semibold text-foreground">{children}</h2>

/**
 * Hälsa & ansvar (v89): friskrivning för kalorimål, viktnedgångstakt, prognoser
 * och kostloggens uppskattningar. Länkas från målen (intro-flödet, Profil → Mål,
 * framstegskortet) och kostloggen. Utkast – ska granskas juridiskt.
 */
export function HealthDisclaimerContent() {
  return (
    <article className="space-y-3 text-sm leading-relaxed text-muted-foreground" data-testid="health-disclaimer">
      <p className="rounded-2xl border border-warning/40 bg-warning/10 px-4 py-3 text-foreground">
        <strong>Kort sagt:</strong> siffrorna i {BRAND.name} är uppskattningar och vägledning – inte medicinska råd. Din kropp är unik, så
        lyssna på den och ta siffrorna med en nypa salt om de inte stämmer för dig.
      </p>

      <H>1. Uppskattningar, inte löften</H>
      <p>
        Kalorimål, makron, energibehov (BMR och TDEE), förbränning, kalorier per måltid, viktprognoser och &quot;når målvikten om X
        veckor&quot; räknas fram med genomsnittliga formler (bland annat Mifflin-St Jeor och ca 7 700 kcal per kilo fett). Verkligheten
        skiljer sig från person till person beroende på genetik, ämnesomsättning, hormoner, sömn, stress, mediciner, vätskebalans och hur
        väl man följer planen. Utfallet kan därför bli både snabbare och långsammare än prognosen – det är normalt och inget fel på dig.
      </p>

      <H>2. Inte medicinsk rådgivning</H>
      <p>
        {BRAND.name} ersätter inte läkare, dietist eller annan vårdpersonal. Prata med vården innan du börjar med ett kaloriunderskott
        eller en ny träningsform om du är gravid eller ammar, är under 18 år, har diabetes, hjärt-kärlsjukdom, njursjukdom eller annan
        sjukdom, tar mediciner som påverkar vikt eller blodsocker, har ett BMI under 18,5 eller har eller har haft en ätstörning.
      </p>

      <H>3. Intensiv viktnedgång</H>
      <p>
        En takt snabbare än ca 0,5 kg per vecka – eller mer än 1 % av kroppsvikten per vecka – är intensiv. Då kan kalorimålet hamna under
        din basala ämnesomsättning, men aldrig under {MIN_KCAL.female.toLocaleString("sv-SE")} kcal (kvinnor) eller{" "}
        {MIN_KCAL.male.toLocaleString("sv-SE")} kcal (män) per dag. Kör en intensiv takt i högst några veckor åt gången, ät mycket protein,
        sov ordentligt och träna styrka för att behålla musklerna. Sluta och gå upp i kalorier om du blir yr, frusen, orkeslös, får
        hjärtklappning, håravfall eller utebliven mens – och kontakta vården om besvären inte går över.
      </p>
      <p>
        Extra rörelse (promenader, cardio) som du lägger till i målen räknas också som en uppskattning. Förbränningen varierar med vikt,
        tempo och kondition, och klockor och appar mäter ofta för högt.
      </p>

      <H>4. Ditt eget ansvar</H>
      <p>
        Du väljer själv dina mål, din takt och hur du tränar och äter, och du ansvarar för att det passar din hälsa. Träning sker på egen
        risk. Värm upp, öka belastningen gradvis och avbryt vid smärta. En PT som coachar dig via {BRAND.name} ansvarar för sin egen
        coachning, se{" "}
        <Link href="/villkor" className="font-medium text-foreground underline underline-offset-4">
          villkoren
        </Link>
        .
      </p>

      <H>5. Ansvarsbegränsning</H>
      <p>
        {COMPANY_LINE} ansvarar inte för skador, hälsobesvär eller uteblivna resultat som uppstår av att du följer siffror, prognoser
        eller förslag i appen, i den utsträckning som lagen tillåter. Det begränsar inte dina rättigheter enligt tvingande
        konsumentskyddslagstiftning.
      </p>

      <H>6. Kontakt</H>
      <p>
        Frågor? Mejla{" "}
        <a href={`mailto:${BRAND.supportEmail}`} className="font-medium text-foreground underline underline-offset-4">
          {BRAND.supportEmail}
        </a>
        . Vid akuta besvär: ring 112. Sjukvårdsrådgivning: 1177.
      </p>
      <p className="pt-2 text-xs">{COMPANY_LINE}</p>
    </article>
  )
}
