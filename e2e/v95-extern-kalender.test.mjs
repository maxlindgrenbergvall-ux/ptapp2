// E2E för v95 i demoläge (mobil 390 px): "Synka kalender" har fliken
// "Din kalender → appen" där klienten klistrar in sin hemliga iCal-länk.
// Fel länkar ger begripliga fel. Med en ansluten kalender visas händelserna
// som grå "Möten"-brickor i veckan och som grå rader under vald dag.
// Servern mot Google/Outlook/iCloud mockas med page.route (inget nät i testet).
//   BASE_URL=http://localhost:3000 node e2e/v95-extern-kalender.test.mjs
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
const noOverflow = () => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

const pad = (n) => String(n).padStart(2, "0")
const now = new Date()
const at = (h, m = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m).toISOString()
const ymd = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
const fake = [
  { start: at(9), end: at(10), allDay: false, title: "Tandläkare" },
  { start: `${ymd}T00:00:00.000Z`, end: new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + 1)).toISOString(), allDay: true, title: "Mammas födelsedag" },
]
const bodies = []
await p.route("**/api/calendar/external", async (route) => {
  const body = JSON.parse(route.request().postData() ?? "{}")
  bodies.push(body)
  if (String(body.url ?? "").includes("trasig")) {
    return route.fulfill({ status: 422, contentType: "application/json", body: JSON.stringify({ error: "Kalendern hittades inte – kontrollera länken." }) })
  }
  route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ connected: true, provider: "google", events: fake }) })
})

await p.goto(base + "/klient/kalender")
await p.waitForSelector("text=Synka kalender")
check((await p.locator("[data-testid=cal-busy]").count()) === 0, "utan ansluten kalender: inga grå möten")
await p.locator("button:has-text('Synka kalender')").first().click()
await p.locator("[data-testid=sync-tab-in]").click()
const input = p.locator("[data-testid=ext-cal-url]")
await input.waitFor()

// Fel länkar stoppas redan i klienten.
await input.fill("https://evil.example.com/cal.ics")
await p.locator("[data-testid=ext-cal-connect-btn]").click()
await p.locator("[data-testid=ext-cal-error]").waitFor()
check(/stöds|Google|Outlook|iCloud/.test(await p.locator("[data-testid=ext-cal-error]").innerText()), "okänd värd ger begripligt fel")
await input.fill("http://calendar.google.com/calendar/ical/x/basic.ics")
await p.locator("[data-testid=ext-cal-connect-btn]").click()
await p.waitForTimeout(200)
check(/https/.test(await p.locator("[data-testid=ext-cal-error]").innerText()), "http godtas inte")
const before = bodies.length
check(before === 0, "ogiltiga länkar skickas aldrig till servern", before)

// Servern svarar med fel → visas, inget sparas.
await input.fill("https://calendar.google.com/calendar/ical/trasig/private-abc/basic.ics")
await p.locator("[data-testid=ext-cal-connect-btn]").click()
await p.waitForFunction(() => /hittades inte/.test(document.querySelector("[data-testid=ext-cal-error]")?.textContent ?? ""))
check((await p.evaluate(() => localStorage.getItem("coavira:extcal:v1"))) === null, "fel från servern: inget sparas")

// Rätt länk → ansluten, maskerad.
await input.fill("webcal://calendar.google.com/calendar/ical/abc%40gmail.com/private-hemlig123/basic.ics")
await p.locator("[data-testid=ext-cal-connect-btn]").click()
await p.locator("[data-testid=ext-cal-connected]").waitFor()
const shown = await p.locator("[data-testid=ext-cal-connected]").innerText()
check(!shown.includes("hemlig123") && shown.includes("calendar.google.com"), "länken visas maskerad", shown)
const saved = await p.evaluate(() => JSON.parse(localStorage.getItem("coavira:extcal:v1") ?? "{}").url)
check(saved?.startsWith("https://calendar.google.com/"), "webcal blir https och sparas (demo)", saved)
await p.keyboard.press("Escape")

// Veckan: grå möten-brickor, dagen: grå rader.
await p.locator("[data-testid=cal-busy]").first().waitFor()
const tile = await p.locator("[data-testid=cal-busy]").first().innerText()
check(tile.trim() === "2", "veckan: dagens bricka visar 2 möten", tile)
check((await p.locator("[data-testid=cal-busy]").count()) === 1, "heldagen spiller inte över till nästa dag")
const rows = await p.locator("[data-testid=ext-cal-event]").allInnerTexts()
check(rows.length === 2 && rows.some((r) => /Heldag/.test(r) && /födelsedag/.test(r)) && rows.some((r) => /09[:.]00/.test(r) && /Tandläkare/.test(r)), "dagen: heldag + tid och titel", rows)
check(rows.every((r) => /Din kalender/i.test(r)), "raderna är märkta Din kalender")
check(await noOverflow(), "ingen sidledsscroll på 390 px")
const last = bodies.at(-1)
check(last?.url === saved && typeof last.from === "string", "demo: länken skickas med i anropet")

// Koppla bort.
await p.getByRole("button", { name: "Synka kalender" }).first().click()
await p.locator("[data-testid=sync-tab-in]").click()
await p.locator("[data-testid=ext-cal-remove]").click()
await p.locator("[role=alertdialog] button:has-text('Koppla bort'), [role=dialog] button:has-text('Koppla bort')").last().click()
await p.locator("[data-testid=ext-cal-url]").waitFor()
await p.keyboard.press("Escape")
await p.waitForTimeout(300)
check((await p.locator("[data-testid=cal-busy]").count()) === 0 && (await p.locator("[data-testid=ext-cal-event]").count()) === 0, "bortkopplad: inga grå möten kvar")

check(errors.length === 0, "inga sidfel", errors)
await browser.close()
