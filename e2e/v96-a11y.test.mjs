// Tillgänglighet (v96) i demoläge, mobil 390 px, ljust och mörkt läge:
//  - axe-core (WCAG 2.1 A/AA + bästa praxis) på huvudflödena: hem, logga pass, kost,
//    kalender/boka, framsteg, profil, PT-översikt m.fl. Kritiska och allvarliga fel = rött.
//  - öppna dialoger (eget pass, boka pass) och passloggern skannas också.
//  - 200 % textstorlek (som största textstorleken i iOS/Android): ingen sidledsscroll.
//   node scripts/e2e.mjs demo v96-a11y
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { chromium } from "playwright"

const base = process.env.BASE_URL ?? "http://localhost:3000"
const axeSource = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8")
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const errors = []
const check = (c, m, d) => {
  console.log(c ? "ok  " : "FAIL", m, c || d === undefined ? "" : JSON.stringify(d, null, 1).slice(0, 1500))
  if (!c) process.exitCode = 1
}

const PAGES = [
  ["/", null],
  ["/kom-igang", null],
  ["/klient", "[data-testid=today-view]"],
  ["/klient/kalender", "[data-testid=training-hub]"],
  ["/klient/kost", null],
  ["/klient/recept", null],
  ["/klient/framsteg", null],
  ["/klient/profil", null],
  ["/klient/schema", null],
  ["/klient/hyrox", null],
  ["/klient/installningar", null],
  ["/pt", null],
  ["/pt/kalender", null],
  ["/pt/klienter", null],
  ["/pt/kost", null],
  ["/pt/pass", null],
  ["/pt/profil", null],
]

/** Kör axe och returnerar kritiska/allvarliga fel (moderata och mindre loggas bara). */
async function scan(page, label) {
  await page.addScriptTag({ content: axeSource })
  const violations = await page.evaluate(async () => {
    const r = await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"], resultTypes: ["violations"] })
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 3).map((n) => `${n.html.slice(0, 120)} – ${(n.failureSummary ?? "").split("\n")[1]?.trim() ?? ""}`) }))
  })
  const bad = violations.filter((v) => v.impact === "critical" || v.impact === "serious")
  for (const v of violations.filter((v) => !bad.includes(v))) console.log(`     (${v.impact}) ${label}: ${v.id}`)
  return bad
}

for (const scheme of ["light", "dark"]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: scheme })
  const p = await ctx.newPage()
  p.on("pageerror", (e) => errors.push(e.message))
  await p.goto(base + "/klient")
  await p.waitForSelector("[data-testid=today-view]")
  for (const [path, ready] of PAGES) {
    await p.goto(base + path)
    if (ready) await p.waitForSelector(ready)
    await p.waitForLoadState("networkidle").catch(() => {})
    await p.waitForTimeout(400)
    const bad = await scan(p, `${scheme} ${path}`)
    check(bad.length === 0, `${scheme === "dark" ? "mörkt" : "ljust"} ${path}: inga allvarliga tillgänglighetsfel`, bad)
  }

  // Dialoger och passloggern.
  await p.goto(base + "/klient/kalender")
  await p.locator("[data-testid=training-hub] button:has-text('Eget pass')").click()
  await p.waitForSelector("[role=dialog]")
  await p.waitForTimeout(300)
  check((await scan(p, "eget pass")).length === 0, `${scheme}: dialogen Eget pass`)
  await p.keyboard.press("Escape")
  await p.goto(base + "/klient")
  await p.locator("[data-testid=next-workout]").click()
  await p.waitForSelector("[data-logger-header]")
  await p.waitForTimeout(400)
  const logger = await scan(p, "passloggern")
  check(logger.length === 0, `${scheme}: passloggern (logga pass)`, logger)
  await ctx.close()
}

// Stor text: 200 % (största dynamiska textstorleken) utan att något hamnar utanför skärmen i sidled.
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const p = await ctx.newPage()
  for (const path of ["/klient", "/klient/kalender", "/klient/kost", "/klient/framsteg", "/pt", "/pt/kalender"]) {
    await p.goto(base + path)
    await p.waitForLoadState("networkidle").catch(() => {})
    await p.addStyleTag({ content: "html { font-size: 200% !important }" })
    await p.waitForTimeout(300)
    const wide = await p.evaluate(() => ({ page: document.documentElement.scrollWidth, view: window.innerWidth }))
    check(wide.page <= wide.view + 1, `200 % text ${path}: ingen sidledsscroll`, wide)
  }
  await ctx.close()
}

check(errors.length === 0, "inga sidfel", errors)
await browser.close()
