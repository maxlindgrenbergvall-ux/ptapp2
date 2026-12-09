// E2E för v89 i demoläge: snabbare viktnedgång (intensiv takt + extra rörelse),
// Hälsa & ansvar, kalorier per måltid på kostbrickorna, bakåtpilen på
// startsidan, Coavira AB:s org.nr och inga Apple Pay-löften för PT:er.
//   npm run build && npm start   (utan Supabase-variabler)
//   BASE_URL=http://localhost:3000 node e2e/v89-mal-kost-layout.test.mjs [skärmbildsmapp]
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

const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "dark", deviceScaleFactor: 2 })
const p = await ctx.newPage()
p.on("pageerror", (e) => errors.push(`${p.url()} pageerror: ${e.message}`))
const demo = () => p.evaluate(() => JSON.parse(localStorage["coavira:demo:v5"]).data)
const noOverflow = () => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

// ------------------------------------------------- 1. startsidans bakåtpil ---
await p.goto(base + "/kom-igang")
await p.click("[data-testid=start-role-client]")
await p.waitForSelector("[data-testid=start-panel-client]")
await p.click("[data-testid=start-back]")
await p.waitForSelector("[data-testid=start-choose]")
check((await p.locator("[data-start-screen]").getAttribute("data-view")) === "choose", "pilen tar en tillbaka till valet")
await p.reload()
await p.waitForSelector("[data-start-screen][data-ready]")
await p.waitForTimeout(400)
check((await p.locator("[data-start-screen]").getAttribute("data-view")) === "choose", "efter pilen: omladdning stannar på valet (öppnar inte Jag tränar igen)")
check((await p.locator("[data-testid=start-role-client] >> text=Senast").count()) === 1, "Senast-brickan finns kvar")
await p.click("[data-testid=start-role-client]")
await p.reload()
await p.waitForSelector("[data-testid=start-panel-client]")
ok("valt igen: nästa besök öppnar panelen direkt")
check(!/Apple Pay/.test(await p.locator("body").innerText()), "startsidan nämner inte Apple Pay")
await p.click("[data-testid=start-back]")
await p.click("[data-testid=start-role-pt]")
await p.waitForSelector("[data-testid=start-panel-pt]")

// ----------------------------------------------------- 2. mål: intensiv takt ---
await p.goto(base + "/klient")
await p.waitForSelector("text=Dagens träning")
await p.evaluate(() => {
  const s = JSON.parse(localStorage["coavira:demo:v5"])
  s.data.goalProfiles = s.data.goalProfiles.filter((g) => g.clientId !== "c1")
  const mira = s.data.goalProfiles[0]
  s.data.goalProfiles.push({ ...mira, clientId: "c1", goals: ["weight_loss"], sex: "female", birthYear: new Date().getFullYear() - 28, heightCm: 165, startWeightKg: 68, currentWeightKg: 68, targetWeightKg: 62, activity: "light", weeklyChangeKg: -0.5, targets: { kcal: 1810, protein: 136, carbs: 180, fat: 50 }, startedAt: new Date().toISOString().slice(0, 10) })
  localStorage["coavira:demo:v5"] = JSON.stringify(s)
})
await p.goto(base + "/klient/profil/mal")
await p.waitForSelector("[data-testid=goal-settings]")
await p.click('[data-testid=rate-slider] button:has-text("Intensiv")')
const kcalText = async () => Number((await p.locator("[data-testid=goal-kcal]").innerText()).replace(/\D/g, ""))
check((await kcalText()) === 1200, `intensiv: kalorimålet får gå under BMR, ned till 1 200 (${await kcalText()})`)
check((await p.locator("[data-testid=goal-warnings]").innerText()).includes("basala ämnesomsättning"), "varning om intag under BMR")
await p.waitForSelector("[data-testid=extra-burn-hint]")
const hint = await p.locator("[data-testid=extra-burn-hint]").innerText()
check(/−0,6\d? kg\/vecka|−0,7 kg\/vecka/.test(hint), `faktisk takt visas (${hint.split("\n")[0]})`)
await p.click("[data-testid=extra-burn-apply]")
await p.waitForTimeout(150)
check((await p.locator("[data-testid=extra-burn-hint]").count()) === 0, "med föreslagen extra rörelse nås −1 kg/vecka")
check((await kcalText()) > 1200 && /rörelse/.test(await p.locator("[data-testid=goal-results]").innerText()), `rörelsen ingår i energibehovet (${await kcalText()} kcal)`)
await p.screenshot({ path: `${out}/v89-mal.png`, fullPage: true })
check(await noOverflow(), "Mål: ingen horisontell overflow")
await p.click("[data-testid=goals-save]")
await p.waitForSelector("text=Målen är uppdaterade")
const saved = (await demo()).goalProfiles.find((g) => g.clientId === "c1")
check(saved.weeklyChangeKg === -1 && saved.extraBurnKcal > 0 && saved.targets.kcal > 1200, `takt och extra rörelse sparas (${saved.extraBurnKcal} kcal)`)

// --------------------------------------------------- 3. Hälsa & ansvar ---
await p.goto(base + "/klient/profil/mal")
await p.locator("[data-testid=goal-disclaimer-link]").first().click()
await p.waitForURL(/\/halsa-och-ansvar$/)
const disc = await p.locator("[data-testid=health-disclaimer]").innerText()
check(/inte medicinska råd/.test(disc) && /person till person/.test(disc) && /1\s200/.test(disc), "Hälsa & ansvar: friskrivning, individuella skillnader och golvet")
check(disc.includes("Coavira AB (org.nr 559619-3671)"), "Hälsa & ansvar: bolaget med org.nr")
await p.screenshot({ path: `${out}/v89-halsa.png`, fullPage: true })

// ------------------------------------------------- 4. kalorier per måltid ---
await p.goto(base + "/klient/kost")
await p.waitForSelector("[data-testid=meal-tiles]")
const targets = await p.locator("[data-testid=meal-tile-target]").allInnerTexts()
// PT:ns kostschema (demo: 2 400 kcal) går före det egna dagsmålet.
const dd = await demo()
const ptPlan = dd.nutritionPlans.find((x) => x.clientId === "c1" && x.active !== false)
const day = ptPlan?.targets.kcal ?? dd.goalProfiles.find((g) => g.clientId === "c1").targets.kcal
const sum = targets.reduce((a, t) => a + Number(t.replace(/\D/g, "")), 0)
check(targets.length === 4 && Math.abs(sum - day) <= 20, `fyra uppskattningar som summerar till dagsmålet (${targets.join(", ")} ≈ ${day})`)
check((await p.locator("[data-testid=meal-estimate-note]").innerText()).includes("viktnedgång"), "förklaring utifrån målbilden")
const blur = await p.locator("[data-testid=meal-tile]").first().evaluate((el) => [getComputedStyle(el).backdropFilter, getComputedStyle(el).willChange])
check(blur[0] === "none" && blur[1] !== "transform", `brickorna ritas utan backdrop-filter och eget lager (${blur.join(", ")})`)
await p.locator("[data-testid=meal-tiles]").screenshot({ path: `${out}/v89-kostbrickor.png` })

// ---------------------------------------------------- 5. bolag och betalning ---
for (const path of ["/villkor", "/integritet", "/villkor/pt", "/support"]) {
  await p.goto(base + path)
  check((await p.locator("main").innerText()).includes("559619-3671"), `${path}: Coavira AB:s org.nr`)
}
await p.goto(base + "/bli-pt")
await p.waitForTimeout(800)
check(!/Apple Pay/.test(await p.locator("body").innerText()), "Bli PT: inget om Apple Pay")

// ------------------------------------------------------------- 6. layouten ---
await p.goto(base + "/pt")
await p.waitForSelector("h1.reel-title")
const after = await p.locator("h1.reel-title").evaluate((el) => getComputedStyle(el, "::after").content)
check(after === '"."', "rubriken slutar med en lime punkt (inte en del av texten)")
const card = await p.locator("[data-slot=card]").first().evaluate((el) => getComputedStyle(el).backgroundImage)
check(/radial-gradient/.test(card), "korten har glaset med lime-glöd")
await p.screenshot({ path: `${out}/v89-pt.png` })

check(errors.length === 0, "inga sidfel", errors)
await browser.close()
console.log(process.exitCode ? "\nV89 E2E MISSLYCKADES" : "\nV89 E2E GODKÄND")
