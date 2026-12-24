import { CookieSettingsButton } from "@/components/cookie-banner"
import { BRAND, COMPANY_LINE } from "@/lib/brand"

/** Integritetspolicyn (utkast) – visas på /integritet och som del 2 i /avtal. */
export function PrivacyContent() {
  return (
    <>
    <div className="space-y-4 text-sm leading-relaxed text-muted-foreground">
      <p>
        <strong className="text-foreground">Personuppgiftsansvarig:</strong> {COMPANY_LINE}, {BRAND.contactEmail}.
      </p>
      <p>
        <strong className="text-foreground">Vad vi sparar:</strong> namn, e-post, dina träningspass och loggade set, vikt,
        kostschema, avbockade måltider, meddelanden med din PT och bokningar.
      </p>
      <p>
        <strong className="text-foreground">Varför:</strong> för att din PT ska kunna lägga upp program och följa din
        utveckling. Uppgifter om träning, vikt och kost räknas som hälsouppgifter och behandlas bara med ditt uttryckliga
        samtycke.
      </p>
      <p>
        <strong className="text-foreground">Vem ser det:</strong> bara du och den PT du aktivt tränar med. En PT som du
        bara skickat en förfrågan till ser ditt namn men ingen hälsodata.
      </p>
      <p id="halsodata">
        <strong className="text-foreground">Apple Hälsa och Health Connect:</strong> bara om du själv kopplar dem.
        Vi läser (och skriver aldrig) aktiv energi, aktiv tid, steg och träningspass (typ, tid, distans, kalorier) för att
        visa din förbränning bredvid kosten och träningen. Datan används bara i Coavira, syns för dig och de PT:er du
        aktivt tränar med, delas aldrig med annonsörer och raderas när du slutar synka eller raderar kontot.
      </p>
      <p>
        <strong className="text-foreground">Var:</strong> i en databas inom EU. På din enhet sparas en kopia så att appen
        fungerar utan uppkoppling; den rensas när du loggar ut. Enheten minns också ditt förnamn, din e-post och hur
        du loggade in, så att du möts av &quot;Välkommen tillbaka&quot; nästa gång (inga lösenord eller nycklar). Det tas bort
        med &quot;Byt konto&quot; eller när du raderar kontot.
      </p>
      <p id="vantelista" className="scroll-mt-24">
        <strong className="text-foreground">Väntelistan:</strong> om du skriver upp dig på coavira.fit/vantelista sparar vi din
        e-post, när du skrev upp dig och vilken sida du kom ifrån. Vi använder adressen för att mejla dig om lanseringen och
        för att ge dig gratismånaden när du skapar ett konto, med stöd av ditt samtycke. Vi delar den inte med annonsörer. Du
        kan när som helst återkalla samtycket genom att mejla {BRAND.contactEmail}, så tar vi bort dig. Raderar du ditt konto
        försvinner du också från listan.
      </p>
      <p>
        <strong className="text-foreground">Dina rättigheter:</strong> du kan ladda ner all din data och radera ditt konto
        i appen under Coavira-loggan → Min data och sekretess. Radering tar bort all data om dig permanent.
      </p>
      <p id="cookies" className="scroll-mt-24">
        <strong className="text-foreground">Cookies på coavira.fit:</strong> om du godkänner statistik använder vi Google
        Analytics 4 för att se hur landningssidan används (sidvisningar, ungefärlig plats på landsnivå, enhet). Inga
        annonsfunktioner används. Utan ditt godkännande laddas Google Analytics inte alls. Appen och kontot spåras aldrig
        med Google Analytics. Du kan ändra ditt val när som helst:{" "}
        <CookieSettingsButton className="font-medium text-foreground underline underline-offset-4" />.
      </p>
    </div>
  </>
  )
}
