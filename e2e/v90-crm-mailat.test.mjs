// E2E för v90 (CRM, demoläge): snabbknappen "Mailat" och vem som skrev en
// anteckning eller loggade en händelse. Samma server som v47 (se e2e/v47-crm.test.mjs),
// eller enklast: CRM_DEMO=1 npm start.
//   BASE_URL=http://localhost:3000 node e2e/v90-crm-mailat.test.mjs [skärmbildsmapp]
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
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const p = await ctx.newPage()
p.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`))
p.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(`console: ${m.text()}`))
const api = async (action, payload = {}) => {
  const res = await p.request.post(`${base}/api/admin/crm`, { data: { action, ...payload } })
  return { status: res.status(), ...(await res.json().catch(() => ({}))) }
}

// ------------------------------------------------------------- 1. API ---
let r = await api("lead.create", { lead: { name: "Mia Mailad", segment: "freelance", city: "Lund" } })
const lead = r.lead ?? r.result?.lead
check(Boolean(lead?.id), "testleaden skapades", r)
r = await api("activity.log", { leadId: lead.id, kind: "email_sent", body: "Från egna inkorgen" })
check(r.status === 200 && r.activity.kind === "email_sent" && r.activity.authorName === "Max", "API: Mailat loggas med författare", r)
check(r.lead.status === "emailed" && r.lead.preferredChannel === "email" && Boolean(r.lead.lastContactedAt) && r.cancelled === 0, "Mailat → Kontaktad, kanal e-post, inga mejl pausas", r.lead)

// ------------------------------------------------------- 2. sidopanelen ---
await p.goto(`${base}/admin/leads`)
await p.waitForSelector("[data-testid=lead-row]")
await p.locator("[data-testid=lead-row]", { hasText: "Mia Mailad" }).first().click()
await p.waitForSelector("[data-testid=quick-log]")
const buttons = await p.locator("[data-testid=quick-log] [data-testid^=log-]").evaluateAll((els) => els.map((e) => e.dataset.testid))
check(buttons[0] === "log-dm_sent" && buttons[1] === "log-email_sent", "Mailat ligger bredvid DM skickat", buttons)
const rows = await p.locator("[data-testid=quick-log] [data-testid^=log-]").evaluateAll((els) => [...new Set(els.map((e) => Math.round(e.getBoundingClientRect().top)))].length)
check(rows === 2, `snabbknapparna fyller två jämna rader (${rows})`)
await p.click("[data-testid=log-email_sent]")
await p.waitForSelector("[data-sonner-toast] >> text=Mailat")
await p.waitForSelector("[data-testid=activities] >> text=Mailat")
check((await p.locator("[data-testid=activity-author]").first().innerText()).startsWith("Max"), "händelsen visar vem som loggade den")

await p.fill("textarea[aria-label='Ny anteckning']", "Skickade presentationen")
await p.click("[data-testid=note-add]")
await p.waitForSelector("[data-testid=notes] >> text=Skickade presentationen")
const author = await p.locator("[data-testid=notes] li", { hasText: "Skickade presentationen" }).locator("[data-testid=note-author]").innerText()
check(author.startsWith("Max"), `anteckningen visar vem som skrev den (${author.trim()})`)
await p.locator("[data-testid=quick-log]").screenshot({ path: `${out}/v90-snabbloggning.png` })

check(errors.length === 0, "inga sidfel", errors)
await browser.close()
console.log(process.exitCode ? "\nV90 E2E MISSLYCKADES" : "\nV90 E2E GODKÄND")
