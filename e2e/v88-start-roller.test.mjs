// E2E för v88: Kom igång med två val – "Jag tränar" och "Jag är PT" – och
// minnet av senaste valet. Demobygge utan Supabase.
//   npm run build && npx next start -p 3001
//   BASE_URL=http://localhost:3001 node e2e/v88-start-roller.test.mjs
import { chromium, devices } from "playwright"

const base = process.env.BASE_URL ?? "http://localhost:3001"
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const errors = []
const ok = (m) => console.log("ok  ", m)
const fail = (m) => {
  console.log("FAIL", m)
  process.exitCode = 1
}
const check = (c, m, detail) => (c ? ok(m) : fail(`${m}${detail === undefined ? "" : ` → ${JSON.stringify(detail)}`}`))
const watch = (p) => {
  p.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`))
  p.on("console", (m) => m.type() === "error" && !/Failed to load resource|google|apple/i.test(m.text()) && errors.push(`console: ${m.text()}`))
  return p
}
const view = (p) => p.locator("[data-start-screen]").getAttribute("data-view")

// ------------------------------------------------------ 1. två val ---
const ctx = await browser.newContext({ ...devices["iPhone 13"], deviceScaleFactor: 1 })
const p = watch(await ctx.newPage())
await p.goto(base + "/kom-igang")
await p.waitForSelector("[data-testid=start-choose]")
check((await view(p)) === "choose", "ny enhet: de två valen visas")
check((await p.locator("[data-testid=start-choose] > button").count()) === 2, "exakt två knappar")
check((await p.locator("text=/Fortsätt med/ >> visible=true").count()) === 0, "inga Apple/Google innan man valt")
check((await p.locator("text=Senast").count()) === 0, "inget \"Senast\" på en ny enhet")
check((await p.locator("footer >> text=Är du PT?").count()) === 0, "den gamla PT-länken i sidfoten är borta")
const fits = await p.evaluate(() => {
  const r = document.querySelector("[data-testid=start-role-pt]").getBoundingClientRect()
  return r.bottom <= window.innerHeight
})
check(fits, "båda knapparna syns utan att scrolla (iPhone 13)")

// ---------------------------------------------------- 2. Jag är PT ---
await p.click("[data-testid=start-role-pt]")
await p.waitForSelector("[data-testid=start-panel-pt]")
check(new URL(p.url()).searchParams.get("som") === "pt", "adressen får ?som=pt")
check(await p.locator("[data-testid=start-role-pill]").isVisible(), "knappen blir en etikett i sidhuvudet")
await p.waitForSelector("[data-testid=start-pt-hero]")
check((await p.locator("[data-testid=start-slideshow]").count()) === 0, "PT-rubriken i stället för klientbildspelet")
check((await p.locator("text=/Fortsätt med/ >> visible=true").count()) === 0, "PT: inga Apple/Google (PT-konton loggar in med e-post)")
check(await p.locator("#start-pt-email").isVisible() && await p.locator("#start-pt-password").isVisible(), "PT: inloggningen direkt i panelen")
check((await p.locator("[data-testid=start-pt-create]").getAttribute("href")) === "/bli-pt", "PT: Skapa PT-konto → /bli-pt")

// Telefonens bakåtknapp: tillbaka till valen.
await p.goBack()
await p.waitForSelector("[data-testid=start-choose]")
check((await view(p)) === "choose" && !new URL(p.url()).searchParams.has("som"), "bakåt: tillbaka till valen")
check((await p.locator("[data-testid=start-role-pt] >> text=Senast").count()) === 1, "\"Senast\" på PT-knappen")

// -------------------------------------------------- 3. Jag tränar ---
await p.click("[data-testid=start-role-client]")
await p.waitForSelector("[data-testid=start-panel-client]")
check(await p.locator("text=Fortsätt med Apple").isVisible() && await p.locator("text=Fortsätt med Google").isVisible(), "klient: Apple och Google")
check((await p.locator("[data-testid=start-panel-client] a[href='/registrera']").count()) === 1 && (await p.locator("[data-testid=start-panel-client] a[href='/logga-in']").count()) === 1, "klient: Registrera och Logga in")
check(await p.locator("[data-testid=start-slideshow]").isVisible(), "klient: bildspelet finns kvar")
await p.click("[data-testid=start-back]")
await p.waitForSelector("[data-testid=start-choose]")
ok("tillbakapilen leder till valen")

// --------------------------------------------------- 4. minnet (E) ---
await p.click("[data-testid=start-role-pt]")
await p.waitForSelector("[data-testid=start-panel-pt]")
await p.goto(base + "/kom-igang")
await p.waitForSelector("[data-testid=start-panel-pt]")
check((await view(p)) === "pt", "omladdning: PT-panelen öppnas direkt")
await p.click("[data-testid=start-back]")
await p.waitForSelector("[data-testid=start-choose]")
ok("från minnet: tillbaka till valen")

// Länk direkt till PT-panelen (t.ex. i ett mejl till en PT).
const q = watch(await (await browser.newContext({ ...devices["iPhone 13"], deviceScaleFactor: 1 })).newPage())
await q.goto(base + "/kom-igang?som=pt")
await q.waitForSelector("[data-testid=start-panel-pt]")
ok("?som=pt öppnar PT-panelen på en ny enhet")

// ------------------------------------------- 5. PT loggar in direkt ---
await q.fill("#start-pt-email", "elin@test.se")
await q.fill("#start-pt-password", "hemligt123")
await q.click("[data-testid=start-panel-pt] button[type=submit]")
await q.waitForURL(base + "/pt")
ok("demo: PT loggar in direkt från startsidan")

// ------------------------------------------ 6. iPhone SE och rörelse ---
const se = watch(await (await browser.newContext({ ...devices["iPhone SE"], deviceScaleFactor: 1, reducedMotion: "reduce" })).newPage())
await se.goto(base + "/kom-igang")
await se.waitForSelector("[data-testid=start-choose]")
const seFits = await se.evaluate(() => document.querySelector("[data-testid=start-role-pt]").getBoundingClientRect().bottom <= window.innerHeight)
check(seFits, "iPhone SE: båda knapparna syns utan att scrolla")
check(await se.evaluate(() => getComputedStyle(document.querySelector(".start-sheen")).display === "none"), "minska rörelse: inget ljussvep")
await se.click("[data-testid=start-role-pt]")
await se.waitForSelector("[data-testid=start-pt-hero]")
await se.waitForTimeout(700)
const loginFits = await se.evaluate(() => document.querySelector("[data-testid=start-panel-pt] button[type=submit]").getBoundingClientRect().bottom <= window.innerHeight)
check(loginFits, "iPhone SE: Logga in-knappen syns utan att scrolla")

check(errors.length === 0, "inga sidfel", errors)
await browser.close()
console.log(process.exitCode ? "\nV88 E2E MISSLYCKADES" : "\nV88 E2E GODKÄND")
