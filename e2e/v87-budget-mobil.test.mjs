// E2E för v87 (CRM, demoläge): budgetmätaren 2027 (API + kort + kostnadslogg)
// och telefonvyn (ingen sidledsscroll, lead-kort, Lägg till leads i en kolumn).
// Samma server som v47 (se e2e/v47-crm.test.mjs).
//   BASE_URL=http://localhost:3000 node e2e/v87-budget-mobil.test.mjs
import { chromium, devices } from "playwright"

const base = process.env.BASE_URL ?? "http://localhost:3000"
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const errors = []
const ok = (m) => console.log("ok  ", m)
const fail = (m) => {
  console.log("FAIL", m)
  process.exitCode = 1
}
const check = (c, m, detail) => (c ? ok(m) : fail(`${m}${detail === undefined ? "" : ` → ${JSON.stringify(detail)}`}`))
const ctx = await browser.newContext({ ...devices["iPhone 13"], deviceScaleFactor: 1 })
const p = await ctx.newPage()
p.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`))
p.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`))
const api = async (action, payload = {}) => {
  const res = await p.request.post(`${base}/api/admin/crm`, { data: { action, ...payload } })
  return { status: res.status(), ...(await res.json().catch(() => ({}))) }
}

// ------------------------------------------------------------- 1. API ---
let r = await api("budget.get", { year: 2027 })
check(r.status === 200 && r.budget.months.length === 12 && r.budget.months.every((m, i) => m.month === i + 1), "budget.get: tolv månader", r.status)
const janBefore = r.budget.months[0].costs
r = await api("cost.add", { cost: { spentOn: "2027-01-10", category: "sales", amountSek: 1234.5, note: "PT-möte Göteborg" } })
check(r.status === 200 && r.cost.amountSek === 1234.5 && r.cost.category === "sales", "cost.add sparar kostnaden", r)
const added = r.cost
r = await api("budget.get", { year: 2027 })
check(Math.abs(r.budget.months[0].costs - janBefore - 1234.5) < 0.01 && r.budget.costs.some((c) => c.id === added.id), "kostnaden räknas in i januari")
check((await api("cost.add", { cost: { spentOn: "2027-01-10", category: "sales", amountSek: -5 } })).status === 400, "negativt belopp nekas")
check((await api("cost.add", { cost: { spentOn: "2027-13-40", category: "sales", amountSek: 5 } })).status === 400, "ogiltigt datum nekas")
check((await api("cost.add", { cost: { spentOn: "2027-01-10", category: "lyx", amountSek: 5 } })).status === 400, "okänd kategori nekas")
check((await api("cost.add", { cost: { spentOn: "2027-01-10", category: "other", amountSek: 5, extra: 1 } })).status === 400, "okända fält nekas")
check((await api("cost.delete", { id: added.id })).status === 200, "cost.delete")
r = await api("budget.get", { year: 2027 })
check(Math.abs(r.budget.months[0].costs - janBefore) < 0.01, "borttagen kostnad räknas inte")

// ------------------------------------------------------- 2. telefonvy ---
await p.goto(`${base}/admin/leads`)
await p.waitForSelector("[data-testid=lead-cards]")
check((await p.locator("[data-testid=budget]").count()) === 0, "mätaren visas inte under Leads")
const width = await p.evaluate(() => {
  const W = document.documentElement.clientWidth
  return [...document.querySelectorAll("[data-testid=crm] *")].filter((el) => {
    const rc = el.getBoundingClientRect()
    if (rc.width === 0 || rc.right <= W + 1) return false
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) if (getComputedStyle(a).overflowX !== "visible") return false
    return true
  }).length
})
check(width === 0, "inget sticker ut i sidled på telefon", width)
check(await p.locator("[data-testid=lead-cards]").isVisible(), "leads visas som kort på telefon")
check(!(await p.locator("[data-testid=lead-table]").isVisible()), "tabellen döljs på telefon")
const kpis = await p.locator("[data-testid=kpis] > div").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)))
check(kpis.length === 5 && kpis[4] > kpis[0] * 1.8, "KPI: två kolumner, sista över hela bredden", kpis)

// ---------------------------------------------------------- 3. mätaren ---
await p.goto(`${base}/admin/analytics`)
await p.waitForSelector("[data-testid=budget-summary]")
const text = async (id) => (await p.locator(`[data-testid=${id}]`).innerText()).replace(/\s/g, " ")
const summary = await text("budget-summary")
check(/370 000 kr/.test(summary) && /289 100 kr/.test(summary), "mätaren visar mål och tak", summary)
check(/3 000 kr tak/.test(await text("budget-costs")), "januaris kostnadstak 3 000 kr")
check(/gräns 12 500 kr/.test(await text("budget-equity")), "stapeln Eget kapital med gränsen 12 500 kr")
await p.click("[data-testid=budget-open]")
await p.waitForSelector("[data-testid=budget-plan]")
check((await p.locator("[data-testid=budget-plan] tbody tr").count()) === 13, "planen: tolv månader + totalt")
await p.click("[data-testid=budget-tab-costs]")
await p.fill("#cost-amount", "2 000")
await p.fill("#cost-note", "Testannons")
await p.click("[data-testid=cost-save]")
await p.waitForSelector("[data-testid=cost-row]:has-text('Testannons')")
ok("kostnad läggs till i dialogen")
await p.keyboard.press("Escape")
await p.waitForTimeout(600)
const before = await text("budget-costs")
check(/kr av 3 000/.test(before) && (await p.locator("[data-testid=budget-costs]").getAttribute("data-level")) === "bad", "kortet uppdateras (2 000 kr till → över januaritaket)", before)
await p.click("[data-testid=budget-open]")
await p.click("[data-testid=budget-tab-costs]")
await p.getByRole("button", { name: "Ta bort Testannons" }).click()
await p.waitForSelector("[data-testid=cost-row]:has-text('Testannons')", { state: "detached" })
ok("kostnad tas bort i dialogen")
await p.keyboard.press("Escape")

// ---------------------------------------------------- 4. Lägg till lead ---
await p.goto(`${base}/admin/leads`)
await p.waitForSelector("[data-testid=lead-cards]")
await p.click("[data-testid=open-add]")
await p.getByRole("tab", { name: /Manuellt/ }).click()
const name = await p.locator("#al-name").boundingBox()
const phone = await p.locator("#al-phone").boundingBox()
const title = await p.locator("#al-title").boundingBox()
check(Math.abs(phone.width - name.width) < 2 && phone.y > title.y + title.height, "formuläret: en kolumn på telefon", { name, phone })
const tabs = await p.locator("[data-testid=add-lead] [role=tab]").evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => [Math.round(r.x), Math.round(r.right)]))
const overlap = tabs.some(([x, right], i) => tabs.some(([x2], j) => j !== i && tabs[j][1] > x && x2 < right && Math.abs(j - i) === 1 && Math.floor(i / 3) === Math.floor(j / 3)))
check(!overlap && tabs.length === 5, "flikarna överlappar inte", tabs)

await p.keyboard.press("Escape")
// CRM:ets startsida (Statistik) visar också mätaren.
await p.goto(`${base}/admin`)
await p.waitForURL(/\/admin\/analytics/)
check(await p.locator("[data-testid=budget]").isVisible({ timeout: 10_000 }).catch(() => false) || (await p.waitForSelector("[data-testid=budget]", { timeout: 10_000 }).then(() => true, () => false)), "mätaren syns på startsidan Statistik")

check(errors.length === 0, "inga konsolfel", errors)
await browser.close()
console.log(process.exitCode ? "\nV87 E2E MISSLYCKADES" : "\nV87 E2E GODKÄND")
