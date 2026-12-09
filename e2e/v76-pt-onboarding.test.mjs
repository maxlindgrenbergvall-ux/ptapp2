// E2E för v76 i demoläge: PT-introt – karusellen före kontot, steg 1 (konto,
// företag, portaler, avtal), steg 2 (Stripe, hoppa över), steg 3 (första paketet),
// återupptagning på rätt steg och statusraden i dashboarden.
//   npm run build && npm start   (utan Supabase-variabler)
//   BASE_URL=http://localhost:3000 node e2e/v76-pt-onboarding.test.mjs [skärmbildsmapp]
import { chromium } from "playwright"
import fs from "node:fs"

const base = process.env.BASE_URL ?? "http://localhost:3000"
const out = process.argv[2] ?? "e2e/screenshots"
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const errors = []
const ok = (m) => console.log("ok  ", m)
const fail = (m, x) => {
  console.log("FAIL", m, x === undefined ? "" : JSON.stringify(x))
  process.exitCode = 1
}
const check = (c, m, x) => (c ? ok(m) : fail(m, x))
const words = (s) => s.trim().split(/\s+/).filter(Boolean).length

const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "dark", deviceScaleFactor: 2 })
const p = await ctx.newPage()
p.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`))
p.on("console", (m) => m.type() === "error" && !/Failed to load resource|ERR_FAILED|net::/.test(m.text()) && errors.push(`console: ${m.text()}`))
const noSideScroll = () => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
const stepText = () => p.locator("[data-testid=pt-flow-step]").innerText()
const lead = () => p.locator("h1:visible").locator("xpath=following-sibling::p[1]").innerText()
// Laddningsskärmen (v70) tonas bort efter varje hel sidladdning – vänta in den före skärmbilder.
const settled = () => p.waitForSelector("[data-testid=boot-splash]", { state: "detached", timeout: 8000 }).catch(() => {}).then(() => p.waitForTimeout(1300))

// ------------------------------------------------------ steg 0: karusellen ---
await p.goto(base + "/kom-igang")
// v88: länken ligger bakom valet "Jag är PT".
await p.locator("[data-testid=start-role-pt]").click()
await p.locator("[data-testid=start-pt-create]").waitFor()
check((await p.locator("a[href='/bli-pt']").count()) >= 1, "Kom igång länkar till \"Bli PT på Coavira\"")
await p.goto(base + "/kom-igang?som=klient")
// v79: klienternas startsida – samma animerade kort som ett bildspel som byter själv.
await p.locator("[data-testid=start-slideshow]").waitFor()
check((await p.locator("[data-testid=start-slide]").count()) === 3, "Kom igång: tre animerade kort")
const autoStart = await p.waitForFunction(() => document.querySelectorAll("[data-testid=start-dot]")[1]?.getAttribute("aria-current") === "true", null, { timeout: 7000 }).then(() => true, () => false)
check(autoStart, "Kom igång: bildspelet byter kort själv (ca 3,5 s)")
await p.goto(base + "/bli-pt")
await p.locator("[data-testid=pt-intro]").waitFor()
const autoPt = await p.waitForFunction(() => document.querySelectorAll("[data-testid=pt-intro-dot]")[1]?.getAttribute("aria-current") === "true", null, { timeout: 7000 }).then(() => true, () => false)
check(autoPt, "PT-introt: bildspelet byter kort själv (ca 3,5 s)")
check((await p.locator("[data-testid=pt-intro-slide]").count()) === 3, "tre korta kort")
check((await p.locator("[data-testid=pt-intro-slide] h1").allInnerTexts()).join(" | ") === "Fyll ditt schema | Smidiga betalningar & friskvård | Full kontroll på din marginal", "korten har rätt rubriker")
const slideWords = await p.locator("[data-testid=pt-intro-slide] p").allInnerTexts()
check(slideWords.every((s) => words(s) <= 15), `en mening per kort, inga textväggar (${slideWords.map(words).join(", ")} ord)`)
await p.locator("[data-testid=pt-intro-dot]").nth(0).click()
await settled()
await p.screenshot({ path: `${out}/v76-intro-1.png` })
await p.locator("[data-testid=pt-intro-dot]").nth(1).click()
await p.waitForTimeout(1800)
await p.screenshot({ path: `${out}/v76-intro-2.png` })
await p.locator("[data-testid=pt-intro-dot]").nth(2).click()
await p.waitForTimeout(1800)
check((await p.locator("[data-testid=pt-intro-dot]").nth(2).getAttribute("aria-current")) === "true", "punkterna byter kort")
check(await noSideScroll(), "ingen sidledsrullning på 390 px")
await p.screenshot({ path: `${out}/v76-intro-3.png` })
check((await p.locator("a[href='/logga-in/pt']").innerText()) === "Logga in", "\"Har du redan ett konto? Logga in\"")
await p.locator("[data-testid=pt-intro-create]").click()

// -------------------------------------------------- steg 1: konto och företag ---
// v77: tre korta sidor – Ditt PT-konto → Ditt företag → Friskvård & avtal.
const toPart = async (n) => {
  await p.locator("[data-testid=pt-flow-next]").click()
  await p.waitForSelector(`form[data-part="${n}"]`)
}
const shows = (text) => p.locator(`text=${text}`).waitFor({ timeout: 3000 }).then(() => true, () => false)
await p.waitForURL(base + "/bli-pt/konto")
await p.locator("[data-testid=pt-signup]").waitFor()
await settled()
check((await stepText()) === "Steg 1 av 3", "Steg 1 av 3")
check((await p.locator("[role=progressbar]").getAttribute("aria-valuenow")) === "1", "progress bar överst")
check(words(await lead()) < 15, `max en kort hjälpmening (${words(await lead())} ord)`)
check((await p.locator("#pt-company").count()) === 0, "en sak i taget: företaget ligger på en egen sida")
await p.screenshot({ path: `${out}/v76-steg1a.png` })
await p.locator("[data-testid=pt-flow-next]").click()
check(await shows("Fyll i förnamn och efternamn"), "tomt formulär: tydligt fel")
check((await p.locator("form[data-part='0']").count()) === 1, "felen stoppar på samma sida")
await p.fill("#pt-first", "Nora")
await p.fill("#pt-last", "Nilsson")
await p.fill("#pt-email", "nora@exempel.se")
await p.fill("#pt-password", "hemligt123")
await toPart(1)
check((await p.locator("h1:visible").innerText()) === "Ditt företag" && words(await lead()) < 15, "sida 2: Ditt företag")
await p.fill("#pt-company", "Nora Nilsson Träning")
await p.fill("#pt-org", "559123-4562")
await p.locator("[data-testid=pt-flow-next]").click()
check(await shows("Kontrollera organisationsnumret"), "ogiltigt organisationsnummer underkänns")
await p.fill("#pt-org", "5591234561")
await p.fill("#pt-address", "Torget 2, 411 01 Göteborg")
await settled()
await p.screenshot({ path: `${out}/v76-steg1b.png` })
await toPart(2)
check((await p.locator("h1:visible").innerText()) === "Friskvård & avtal", "sida 3: Friskvård & avtal")
await p.click("[data-testid=pt-portal-epassi]")
await p.click("[data-testid=pt-portal-edenred]")
check((await p.locator("[data-testid=pt-portal-epassi]").getAttribute("aria-pressed")) === "true", "portalavtal som val")
await p.locator("[data-testid=pt-flow-next]").click()
check(await shows("Godkänn avtalet för att fortsätta"), "avtalet krävs")
await p.click("[data-testid=pt-terms]")
// Tillbaka inom steg 1: inget går förlorat.
await p.click("[data-testid=pt-flow-back]")
await p.waitForSelector('form[data-part="1"]')
check((await p.locator("#pt-company").inputValue()) === "Nora Nilsson Träning", "tillbaka till företaget: uppgifterna finns kvar")
await toPart(2)
check((await p.locator("[data-testid=pt-portal-edenred]").getAttribute("aria-pressed")) === "true", "valen finns kvar")
await p.waitForTimeout(400)
await p.screenshot({ path: `${out}/v76-steg1c.png` })
await p.locator("[data-testid=pt-flow-next]").click()

// ---------------------------------------------------- steg 2: utbetalningar ---
await p.waitForURL(base + "/pt/onboarding")
await p.locator("[data-testid=pt-onboarding-payouts]").waitFor()
check((await stepText()) === "Steg 2 av 3", "steg 2 efter kontot")
const biz = await p.evaluate(() => JSON.parse(localStorage["coavira:demo:business:v1"]).t1)
check(biz.companyName === "Nora Nilsson Träning" && biz.orgNumber === "559123-4561", "företagsuppgifterna sparas i steg 1")
check((await p.locator("h1:visible").innerText()) === "Aktivera utbetalningar", "rubrik: Aktivera utbetalningar")
check((await p.locator("[data-testid=pt-onboarding-payouts] li").allInnerTexts()).join(" | ") === "Direktutbetalning till bankkonto | Kort & Apple Pay | Automatiska PDF-friskvårdskvitton", "tre korta punkter")
check(await p.locator("[data-testid=connect-payouts]").isVisible() && (await p.locator("[data-testid=connect-payouts]").innerText()).includes("Koppla Stripe-konto"), "primärknapp: Koppla Stripe-konto")
await settled()
await p.screenshot({ path: `${out}/v76-steg2.png` })
// Tillbaka: steg 1 öppnas på sista sidan, med uppgifterna kvar.
await p.click("[data-testid=pt-flow-back]")
await p.locator("[data-testid=pt-onboarding-account]").waitFor()
await p.waitForSelector('form[data-part="2"]')
check((await p.locator("[data-testid=pt-portal-epassi]").getAttribute("aria-pressed")) === "true", "tillbaka från steg 2: sista sidan i steg 1, valen kvar")
await p.click("[data-testid=pt-flow-back]")
await p.waitForSelector('form[data-part="1"]')
check((await p.locator("#pt-company").inputValue()) === "Nora Nilsson Träning", "tillbaka: inget går förlorat")
await toPart(2)
await p.locator("[data-testid=pt-flow-next]").click()
await p.locator("[data-testid=pt-onboarding-payouts]").waitFor()
await p.click("[data-testid=skip-payouts]")

// ------------------------------------------------------ steg 3: första paketet ---
await p.locator("[data-testid=pt-onboarding-package]").waitFor()
check((await stepText()) === "Steg 3 av 3", "\"Hoppa över så länge\" går vidare till steg 3")
await p.reload()
await p.locator("[data-testid=pt-onboarding-package]").waitFor()
ok("appen stängd mitt i flödet: återupptas på steg 3")
check(await p.locator("[data-testid=save-first-package]").isDisabled(), "inget paket än: knappen väntar")
await p.click("[data-testid=first-wellness-template]")
check((await p.locator("#first-title").inputValue()) === "Friskvårdsupplägg 3 månader – Personlig träning & skräddarsytt kostschema", "1-klicksgenvägen fyller i friskvårdspaketet")
check((await p.locator("#first-price").inputValue()).replace(/\s/g, "") === "3495", "pris 3 495 kr")
check((await p.locator("[data-testid=first-price-chips] button").allInnerTexts()).map((x) => x.replace(/\s/g, "")).join(",") === "1995kr,2995kr,3995kr,4995kr", "snabbval för friskvårdstak")
check(words(await p.locator("text=Ligg strax under arbetsgivarens bidragstak").innerText()) < 15, "en kort hjälprad under chipsen")
const calc = (await p.locator("[data-testid=first-calc]").innerText()).replace(/\s+/g, " ")
check(/Du får 3 495 kr netto/.test(calc) && /Klienten betalar 3 845 kr/.test(calc), `kompakt kalkyl (${calc})`)
await p.click("[data-testid=first-price-chips] button:has-text('3 995')")
check(/3 595 kr/.test((await p.locator("[data-testid=first-calc-tip]").innerText()).replace(/\s+/g, " ")), "prisförslag när klientens kostnad passerar tusentalet")
await p.click("[data-testid=first-wellness-template]")
await settled()
await p.screenshot({ path: `${out}/v76-steg3.png` })
await p.click("[data-testid=save-first-package]")
await p.waitForURL(/\/pt(\?|$)/)
await p.locator("text=Välkommen till Coavira").waitFor()
ok("\"Spara paket & gå till dashboard\" öppnar dashboarden")
const svc = await p.evaluate(() => JSON.parse(localStorage["coavira:demo:v5"]).data.services.find((s) => s.trainerId === "t1" && s.isWellnessPackage))
check(svc && svc.priceSek === 3495 && svc.kind === "full", "friskvårdspaketet sparas (is_wellness_package)")
const state = await p.evaluate(() => JSON.parse(localStorage["coavira:demo:pt-onboarding:v1"]))
check(state.completed === true, "introt markeras som klart")

// ------------------------------- dashboarden: aktiveringschecklistan (v81) ---
const list = p.locator("[data-testid=activation-checklist]")
await list.waitFor()
check(
  (await list.locator("[data-testid=activation-stripe]").getAttribute("data-done")) === "false" &&
    (await list.locator("[data-testid=activation-package]").getAttribute("data-done")) === "true",
  "överhoppat Stripe-steg: checklistan högst upp – Stripe kvar, paketet klart"
)
check((await p.locator("aside >> text=Publicera den").count()) === 0, "inga långa onboardingtexter i menyn")
const invite = p.locator("[data-testid=invite-client]").first()
check((await invite.getAttribute("data-locked")) === "true", "v81: inbjudan av klienter är låst tills kontot är aktiverat")
await invite.click()
await p.locator("[data-testid=invite-locked] [data-testid=activation-checklist]").waitFor()
ok("v81: låst inbjudan visar checklistan i stället för en kod")
await p.keyboard.press("Escape")
await settled()
await p.screenshot({ path: `${out}/v76-dashboard.png` })
await list.locator("[data-testid=activation-connect]").click()
await list.waitFor({ state: "detached" })
check((await invite.getAttribute("data-locked")) === "false", "v81: Stripe kopplat + ett paket = aktiverad – inbjudan och synlighet låses upp")
await p.goto(base + "/pt/onboarding")
await p.waitForURL(/\/pt(\?|$)/)
ok("ett klart intro skickar vidare till dashboarden")

// "Skapa paket senare" avslutar också introt.
await p.evaluate(() => localStorage.setItem("coavira:demo:pt-onboarding:v1", JSON.stringify({ step: 3, completed: false, payouts: true })))
await p.goto(base + "/pt/onboarding")
await p.locator("[data-testid=pt-onboarding-package]").waitFor()
await p.click("[data-testid=package-later]")
await p.waitForURL(/\/pt(\?|$)/)
check((await p.evaluate(() => JSON.parse(localStorage["coavira:demo:pt-onboarding:v1"]).completed)) === true, "\"Skapa paket senare\" avslutar introt")

check(errors.length === 0, `inga konsolfel${errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""}`)
await browser.close()
