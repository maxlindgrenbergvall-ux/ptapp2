import Link from "next/link"

import { BRAND, COMPANY_LINE } from "@/lib/brand"

/** Användarvillkoren (utkast) – visas på /villkor och som del 1 i /avtal. */
export function TermsContent() {
  return (
    <>
    <div className="space-y-4 text-sm leading-relaxed text-muted-foreground">
      <p>
        <strong className="text-foreground">Vem vi är:</strong> {BRAND.name} drivs av {COMPANY_LINE}. Villkoren gäller mellan dig och {BRAND.legalName}.
      </p>
      <p>
        <strong className="text-foreground">PT:er:</strong> PT:er skapar sitt konto själva. Profilen visas i Hitta PT först när {BRAND.name}
        granskat certifikaten manuellt ({BRAND.certificationEmail}). PT:n sätter själv sina priser och ansvarar för sin coachning.
      </p>
      <p>
        <strong className="text-foreground">Köp och betalning:</strong> du betalar PT:ns tjänster med kort via Stripe. Priset
        du ser är priset du betalar. Köpta pass dras från ditt saldo när de bokas eller schemaläggs, och ett avbokat pass
        ger tillbaka passet.
      </p>
      <p>
        <strong className="text-foreground">Kost:</strong> kostschema ingår när du köpt kostcoaching. Du kan ha flera PT:er
        men bara ett aktivt kostschema åt gången.
      </p>
      <p>
        <strong className="text-foreground">Chatt och samtal:</strong> röst- och videosamtal öppnas när du köpt en tjänst
        eller har ett bokat pass med PT:n.
      </p>
      <p>
        <strong className="text-foreground">Regler och avstängning:</strong> du följer{" "}
        <Link href="/communityregler" className="font-medium text-foreground underline underline-offset-4">
          communityreglerna
        </Link>
        . Bryter du mot dem kan {BRAND.name} ta bort innehåll, varna, stänga av kontot tillfälligt eller tills vidare, eller
        avsluta det – med motivering och rätt att överklaga.
      </p>
      <p>
        <strong className="text-foreground">Ditt konto:</strong> du kan när som helst avsluta samarbetet med en PT, ladda ner
        din data och radera ditt konto. Läs mer under{" "}
        <Link href="/integritet" className="font-medium text-foreground underline underline-offset-4">
          Integritet
        </Link>
        .
      </p>
      <p>
        <strong className="text-foreground">Kontakt:</strong>{" "}
        <a href={`mailto:${BRAND.contactEmail}`} className="font-medium text-foreground underline underline-offset-4">
          {BRAND.contactEmail}
        </a>
      </p>
    </div>
  </>
  )
}
