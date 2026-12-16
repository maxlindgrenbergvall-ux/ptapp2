// E2E för v93 i demoläge (mobil 390 px): Hyrox-tidtagningen – länken från
// Träning, val av pass/division, varvning med ångra, resultat med splittar och
// historik som finns kvar efter omladdning.
//   BASE_URL=http://localhost:3000 node e2e/v93-hyrox.test.mjs
import { chromium } from "playwright"

const base = process.env.BASE_URL ?? "http://localhost:3000"
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const errors = []
const check = (c, m, d) => {
  console.log(c ? "ok  " : "FAIL", m, c || d === undefined ? "" : JSON.stringify(d))
  if (!c) process.exitCode = 1
}

const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
const p = await ctx.newPage()
p.on("pageerror", (e) => errors.push(e.message))

await p.goto(base + "/klient/schema")
await p.waitForSelector("[data-testid=hyrox-timer-link]")
check(true, "Träning länkar till Hyrox-tidtagningen")
await p.click("[data-testid=hyrox-timer-link]")
await p.waitForURL(/\/klient\/hyrox$/)
await p.waitForSelector("[data-testid=hyrox-setup]")
check(await p.locator("text=Sled Push").first().isVisible(), "hel simulering visar stationerna")

// Halv simulering, Open herr, utan Roxzone → 8 delar.
await p.click("[data-testid=hyrox-format-half]")
await p.click("[data-testid=hyrox-division-open_m]")
await p.click("[data-testid=hyrox-start]")
await p.waitForSelector("[data-testid=hyrox-running]")
check((await p.locator("[data-testid=hyrox-current]").getAttribute("data-kind")) === "run", "första delen är 1 km löpning")
await p.click("[data-testid=hyrox-lap]")
check((await p.locator("[data-testid=hyrox-current]").getAttribute("data-kind")) === "station", "sedan första stationen")
await p.click("[data-testid=hyrox-undo]")
check((await p.locator("[data-testid=hyrox-current]").getAttribute("data-kind")) === "run", "Ångra tar tillbaka varvet")
// Klockan överlever en omladdning.
await p.reload()
await p.waitForSelector("[data-testid=hyrox-running]")
check(true, "pågående lopp finns kvar efter omladdning")
for (let i = 0; i < 8; i++) {
  await p.waitForTimeout(60)
  await p.click("[data-testid=hyrox-lap]")
}
await p.waitForSelector("[data-testid=hyrox-result]")
check(/\d+:\d{2}/.test(await p.locator("[data-testid=hyrox-total]").innerText()), "resultat med totaltid")
check((await p.locator("[data-testid=hyrox-splits] li").count()) >= 8, "splittar per del", await p.locator("[data-testid=hyrox-splits] li").count())
check((await p.locator("[data-testid=hyrox-save-pr]").count()) === 0, "halv simulering sparas inte som Hyrox-tid (bara hela loppet)")
await p.click("[data-testid=hyrox-new]")
await p.waitForSelector("[data-testid=hyrox-history]")
check((await p.locator("[data-testid=hyrox-history] li").count()) >= 1, "historiken visar loppet")
check(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "ingen sidledsscroll på 390 px")
check(errors.length === 0, "inga sidfel", errors)
await browser.close()
if (!process.exitCode) console.log("\nV93 HYROX E2E GODKÄND")
