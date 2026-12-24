// E2E för v100, väntelistan (/vantelista), i demoläge med CRM_DEMO=1:
// formuläret syns utan att scrolla i Instagrams webbläsare, ogiltig adress och serverfel
// visas, dubbletter avslöjas inte, robotfällan, admin (lista, export, ta bort) och bredder.
//   node scripts/e2e.mjs demo v100
import { chromium } from "playwright"

const base = process.env.BASE_URL ?? "http://localhost:3000"
const shots = process.env.SHOTS
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const errors = []
const check = (c, m, d) => {
  console.log(c ? "ok  " : "FAIL", m, c || d === undefined ? "" : JSON.stringify(d))
  if (!c) process.exitCode = 1
}
const open = async (opts) => {
  const p = await (await browser.newContext(opts)).newPage()
  p.on("pageerror", (e) => errors.push(e.message))
  return p
}
const post = (body) => fetch(`${base}/api/waitlist`, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) })
const tag = Date.now().toString(36)
const mail = `lisa.${tag}@exempel.se`

// iPhone i Instagrams webbläsare: ungefär 390 × 660 synliga punkter.
const p = await open({ viewport: { width: 390, height: 660 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })
await p.goto(`${base}/vantelista?utm_source=instagram&utm_campaign=julreel`)
const button = p.getByRole("button", { name: "Ställ mig på listan" })
await button.waitFor()
const bottom = await button.evaluate((el) => el.getBoundingClientRect().bottom)
check(bottom <= 660, "formuläret syns utan att scrolla", bottom)
check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "ingen sidledsscroll på mobil")
check((await p.locator('a[href="/"]').count()) === 0, "fristående kampanjsida: ingen länk till startsidan")
check((await fetch(`${base}/og-vantelista.jpg`)).headers.get("content-type") === "image/jpeg", "egen delningsbild")
check(await p.getByLabel("Din e-post").evaluate((el) => el.offsetHeight >= 48), "mejlfältet är lätt att träffa")
check(await p.evaluate(() => ["vl-flake", "vl-foreL", "vl-foreR"].every((c) => document.querySelector(`.${c}`)?.getAnimations().length === 1)), "snön och tomten rör sig")
if (shots) await p.screenshot({ path: `${shots}/v100-mobil.png` })

await button.click()
check(await p.getByRole("alert").filter({ hasText: "Skriv en giltig e-postadress" }).isVisible(), "tom adress: tydligt fel")
check(await p.getByLabel("Din e-post").evaluate((el) => el === document.activeElement), "fokus tillbaka i fältet")
await p.getByLabel("Din e-post").fill(` ${mail.toUpperCase()} `)
await p.route("**/api/waitlist", (r) => r.fulfill({ status: 503, contentType: "application/json", body: '{"error":"Det gick inte att spara just nu. Försök igen om en stund."}' }))
await button.click()
await p.getByRole("alert").filter({ hasText: "Det gick inte att spara" }).waitFor()
check(!(await p.getByTestId("waitlist-done").isVisible()), "serverfel visas som fel, inte som klart")
await p.unroute("**/api/waitlist")
await button.click()
await p.getByTestId("waitlist-done").waitFor()
check((await p.getByTestId("waitlist-done").innerText()).includes(mail), "bekräftelsen visar adressen")
check(await p.getByRole("heading", { name: "Du står på listan!" }).evaluate((el) => el === document.activeElement), "fokus på bekräftelsen")
await p.waitForTimeout(900)
const lifted = await p.evaluate(() => {
  const hand = (c) => document.querySelector(`.${c}`).getBoundingClientRect().top
  return Math.max(hand("vl-foreL"), hand("vl-foreR")) < document.querySelector(".vl-svg ellipse").getBoundingClientRect().top
})
check(lifted, "tomten lyfter hantlarna")
if (shots) await p.getByTestId("waitlist-done").locator("xpath=ancestor::section").screenshot({ path: `${shots}/v100-klar-hel.png` })
if (shots) await p.screenshot({ path: `${shots}/v100-klar.png` })

// API:t
const again = await post({ email: mail })
check(again.status === 200 && (await again.text()) === '{"ok":true}', "samma adress igen ger samma svar")
check((await post({ email: "nej" })).status === 400 && (await post("{")).status === 400, "ogiltigt nekas")
check((await post({ email: `robot.${tag}@exempel.se`, website: "x" })).status === 200, "robotfällan svarar som vanligt")
await post({ email: `formel.${tag}@exempel.se`, utm_source: "=HYPERLINK(1)" })
check((await fetch(`${base}/api/waitlist`, { method: "POST", headers: { origin: "https://evil.example" }, body: JSON.stringify({ email: mail }) })).status === 403, "andra sajter kan inte posta")

// Admin
const a = await open({ viewport: { width: 1280, height: 800 } })
await a.goto(`${base}/admin/vantelista`)
const rows = a.getByTestId("waitlist-rows")
await rows.getByText(mail).waitFor()
const text = await rows.innerText()
check(text.split(mail).length === 2 && /Instagram · julreel/.test(text), "en rad per adress, med källa och kampanj")
check(!text.includes("robot."), "roboten sparades inte")
if (shots) await a.screenshot({ path: `${shots}/v100-admin.png` })
const csv = await (await fetch(`${base}/api/admin/waitlist`)).text()
check(csv.includes(mail) && csv.includes("'=HYPERLINK(1)"), "exporten har adressen och oskadliggör formler")
await a.getByRole("button", { name: `Ta bort ${mail}` }).click()
await a.getByRole("button", { name: "Ta bort", exact: true }).click()
await rows.getByText(mail).waitFor({ state: "detached" })
check(true, "admin kan ta bort en adress")

for (const [w, h] of [[320, 568], [768, 1024], [1440, 900]]) {
  const q = await open({ viewport: { width: w, height: h }, reducedMotion: "reduce" })
  await q.goto(`${base}/vantelista`)
  check(await q.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `ingen sidledsscroll vid ${w} px`)
  check(await q.locator(".vl-foreL").evaluate((el) => getComputedStyle(el).animationName === "none"), `"Minska rörelse" respekteras vid ${w} px`)
  if (shots) await q.screenshot({ path: `${shots}/v100-${w}.png`, fullPage: w !== 320 })
}
if (shots) {
  const f = await open({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true })
  await f.goto(`${base}/vantelista`)
  await f.screenshot({ path: `${shots}/v100-hel.png`, fullPage: true })
}
check(errors.length === 0, "inga skriptfel", errors)
await browser.close()
