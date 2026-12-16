// E2E för v95 i demoläge (mobil 390 px): "Visa min kalender" i Mina pass.
// I appen ger ett tryck telefonens tillåt-ruta, sedan visas telefonens möten
// som grå "Möten"-brickor i veckan och grå rader under vald dag. "Dölj" tar
// bort dem. På webben syns ingenting av detta.
// Appens native-brygga simuleras (CapacitorCustomPlatform + PluginHeaders).
//   BASE_URL=http://localhost:3000 node e2e/v95-extern-kalender.test.mjs
import { chromium } from "playwright"

const base = process.env.BASE_URL ?? "http://localhost:3000"
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const errors = []
const check = (c, m, d) => {
  console.log(c ? "ok  " : "FAIL", m, c || d === undefined ? "" : JSON.stringify(d))
  if (!c) process.exitCode = 1
}
const viewport = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }

// ------------------------------------------------------------ 1. webben ---
{
  const ctx = await browser.newContext(viewport)
  const p = await ctx.newPage()
  p.on("pageerror", (e) => errors.push(e.message))
  await p.goto(base + "/klient/kalender")
  await p.waitForSelector("text=Synka kalender")
  await p.waitForTimeout(500)
  check((await p.locator("[data-testid=device-cal-on-btn]").count()) === 0, "webben: ingen Visa min kalender-knapp")
  check((await p.locator("[data-testid=sync-tab-in]").count()) === 0, "webben: inget länkflöde kvar i Synka kalender")
  await ctx.close()
}

// ------------------------------------------------------ 2. i appen (iOS) ---
const ctx = await browser.newContext(viewport)
const p = await ctx.newPage()
p.on("pageerror", (e) => errors.push(e.message))
await p.addInitScript(() => {
  const now = new Date()
  const at = (h) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h).getTime()
  const midnight = (d) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + d).getTime()
  window.__calls = []
  window.__answer = "denied"
  window.CapacitorCustomPlatform = { name: "ios", plugins: {} }
  const methods = ["requestReadOnlyCalendarAccess", "listEventsInRange"].map((name) => ({ name, rtype: "promise" }))
  window.Capacitor = {
    PluginHeaders: [{ name: "CapacitorCalendar", methods }],
    nativePromise: async (plugin, method, opts) => {
      window.__calls.push(method)
      if (method === "requestReadOnlyCalendarAccess") return { result: window.__answer }
      if (method === "listEventsInRange")
        return {
          result: [
            { startDate: at(9), endDate: at(10), isAllDay: false, title: "Tandläkare", status: "confirmed" },
            { startDate: midnight(0), endDate: midnight(1), isAllDay: true, title: "Mammas födelsedag", status: null },
            { startDate: at(15), endDate: at(16), isAllDay: false, title: "Inställt möte", status: "canceled" },
          ].filter((e) => e.endDate > opts.from && e.startDate < opts.to),
        }
      throw new Error("not implemented")
    },
  }
})
await p.goto(base + "/klient/kalender")
const btn = p.locator("[data-testid=device-cal-on-btn]")
await btn.waitFor()
check(/Visa min kalender/.test(await btn.innerText()), "appen: knappen Visa min kalender finns")

// Nekar i systemrutan → inget visas, en hjälpsam rad.
await btn.click()
await p.locator("text=Kalendern är inte tillåten").waitFor()
check((await p.locator("[data-testid=cal-busy]").count()) === 0, "nekad: inga möten")
check(!(await p.evaluate(() => window.__calls.includes("listEventsInRange"))), "nekad: kalendern läses aldrig")

// Tillåter → möten i veckan och under dagen.
await p.evaluate(() => (window.__answer = "granted"))
await btn.click()
await p.locator("[data-testid=cal-busy]").first().waitFor()
check((await p.locator("[data-testid=cal-busy]").first().innerText()).trim() === "2", "veckan: dagens bricka visar 2 möten (inställda räknas inte)")
check((await p.locator("[data-testid=cal-busy]").count()) === 1, "heldagen spiller inte över till nästa dag")
const rows = await p.locator("[data-testid=device-cal-event]").allInnerTexts()
check(rows.length === 2 && rows.some((r) => /Heldag/.test(r) && /födelsedag/.test(r)) && rows.some((r) => /09[:.]00/.test(r) && /Tandläkare/.test(r)), "dagen: heldag + tid och titel", rows)
check((await p.locator("[data-testid=device-cal-day]").getAttribute("aria-label")) === "Din kalender", "listan heter Din kalender")
check(!rows.some((r) => /Inställt/.test(r)), "inställda möten visas inte")
check(await p.locator("[data-testid=device-cal-on]").isVisible(), "påslagen: diskret rad med Dölj")
check(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "ingen sidledsscroll på 390 px")

// Påslagen även efter omladdning, utan ny fråga.
await p.reload()
await p.locator("[data-testid=cal-busy]").first().waitFor()
check((await p.evaluate(() => window.__calls.filter((c) => c === "requestReadOnlyCalendarAccess").length)) === 0, "omladdning: ingen ny tillåt-fråga")

// Dölj.
await p.locator("[data-testid=device-cal-off]").click()
await p.locator("[data-testid=device-cal-on-btn]").waitFor()
check((await p.locator("[data-testid=cal-busy]").count()) === 0 && (await p.locator("[data-testid=device-cal-event]").count()) === 0, "Dölj: inga grå möten kvar")

check(errors.length === 0, "inga sidfel", errors)
await browser.close()
