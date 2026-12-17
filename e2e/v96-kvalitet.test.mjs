// E2E för v96 i demoläge (mobil 390 px), servern med CRM_DEMO=1 (som sviten "demo"):
//  1. inbjudningslänkar öppnar "Jag tränar" direkt – koden syns utan att man letar
//  2. "Kom igång": tre steg som bockas av av sig själva och försvinner när allt är klart
//  3. Mina pass är träningens hem: upplägg, Hyrox och eget pass ett tryck bort
//  4. passet utan nät: starta, logga, tillbaka och öppna igen – ingen felsida
//  5. felövervakningen: fel rapporteras tvättade (ingen e-post/inga nummer) till /admin/fel
//   node scripts/e2e.mjs demo v96
import { chromium } from "playwright"

const base = process.env.BASE_URL ?? "http://localhost:3000"
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {})
const errors = []
const check = (c, m, d) => {
  console.log(c ? "ok  " : "FAIL", m, c || d === undefined ? "" : JSON.stringify(d))
  if (!c) process.exitCode = 1
}
// En vanlig iPhone-webbläsare: felrapporter från "HeadlessChrome" sorteras bort som robotar.
const mobile = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1" }
const ctx = await browser.newContext(mobile)
const p = await ctx.newPage()
const watch = (page) => page.on("pageerror", (e) => !/v96-avsiktligt/.test(e.message) && errors.push(e.message))
watch(p)
const KEY = "coavira:demo:v5"
const patch = (fn) =>
  p.evaluate(
    ([k, src]) => {
      const s = JSON.parse(localStorage[k])
      new Function("d", src)(s.data)
      localStorage[k] = JSON.stringify(s)
    },
    [KEY, fn]
  )
const noOverflow = () => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

// ------------------------------------------------- 1. inbjudningslänkar ---
{
  const c = await browser.newContext(mobile)
  const q = await c.newPage()
  watch(q)
  await q.goto(base + "/ref/SARA7KQ2")
  await q.waitForSelector("[data-testid=referral-banner]", { timeout: 10_000 }).catch(() => {})
  check(await q.locator("[data-testid=referral-banner]").isVisible(), "vänkod: Jag tränar öppnas direkt och koden syns")
  check((await q.locator("[data-start-screen]").getAttribute("data-view")) === "client", "startskärmen visar klientpanelen")
  await q.goto(base + "/kom-igang")
  await q.waitForTimeout(400)
  check((await q.locator("[data-start-screen]").getAttribute("data-view")) !== "pt", "utan kod: inget tvingat PT-läge")
  await c.close()
}

// ------------------------------------------------------- 2. Kom igång ---
await p.goto(base + "/klient")
await p.waitForSelector("[data-testid=today-view]")
// En helt ny klient: inga mål, inget upplägg, inga pass (det riktiga sparas för att läggas tillbaka).
await patch(`localStorage["v96:spara"] = JSON.stringify({ splits: d.activeSplits.filter((s) => s.clientId === "c1"), goals: d.goalProfiles.filter((g) => g.clientId === "c1"), workouts: d.workouts.filter((w) => w.clientId === "c1") })`)
await patch(`d.goalProfiles = d.goalProfiles.filter((g) => g.clientId !== "c1"); d.activeSplits = d.activeSplits.filter((s) => s.clientId !== "c1"); d.workouts = d.workouts.filter((w) => w.clientId !== "c1")`)
await p.reload()
const card = p.locator("[data-testid=onboarding-card]")
await card.waitFor()
check((await card.getAttribute("data-done")) === "0" && /0 av 3 klara/.test(await card.innerText()), "ny klient: Kom igång med 0 av 3")
check((await card.locator("[data-step=goals]").getAttribute("data-state")) === "next", "första steget (mål) är framhävt")
check((await card.locator("[data-step=goals] a").getAttribute("href")) === "/klient/intro", "målsteget leder till intro-flödet")
const top = await p.evaluate(() => {
  const t = (id) => document.querySelector(`[data-testid=${id}]`)?.getBoundingClientRect().top ?? -1
  return [t("onboarding-card"), t("today-training"), t("nutrition-shortcut")]
})
check(top[0] >= 0 && top[0] < top[1] && top[1] < top[2], "kortet ligger överst, hemskärmens ordning (pass → kost) är kvar", top)
await patch(`d.activeSplits.push({ clientId: "c1", name: "Helkropp", short: "Helkropp", key: "full_body", days: [{ name: "Helkropp A", focus: "Helkropp", exercises: [] }], daysPerWeek: 3, nextDay: 0, updatedAt: new Date().toISOString() })`)
await p.reload()
await card.waitFor()
check((await card.getAttribute("data-done")) === "1" && (await card.locator("[data-step=plan]").getAttribute("data-state")) === "done", "valt upplägg bockas av av sig självt")
await patch(`const v = JSON.parse(localStorage["v96:spara"]); d.activeSplits = d.activeSplits.filter((s) => s.clientId !== "c1").concat(v.splits); d.goalProfiles.push(...v.goals, { ...d.goalProfiles[0], clientId: "c1" }); d.workouts.push(...v.workouts)`)
await p.reload()
await p.waitForSelector("[data-testid=today-view]")
await p.waitForTimeout(300)
check((await card.count()) === 0, "allt klart: kortet försvinner", await card.getAttribute("data-done").catch(() => null))
check(await noOverflow(), "hemskärmen: ingen sidledsscroll")

// ----------------------------------------------- 3. träningens hem ---
await p.goto(base + "/klient/kalender")
const hub = p.locator("[data-testid=training-hub]")
await hub.waitFor()
check((await hub.locator("a, button").count()) === 3, "Mina pass: tre genvägar (upplägg, Hyrox, eget pass)")
check((await p.locator("[data-testid=hub-plan]").getAttribute("href")) === "/klient/schema" && /PPL/.test(await p.locator("[data-testid=hub-plan]").innerText()), "upplägget visar sitt namn och leder till uppläggen")
check((await p.locator("[data-testid=hub-hyrox]").getAttribute("href")) === "/klient/hyrox", "Hyrox-tiden ett tryck bort")
await hub.locator("button:has-text('Eget pass')").click()
await p.waitForSelector("[role=dialog] >> text=Eget pass")
check(true, "Eget pass öppnar dialogen direkt")
await p.keyboard.press("Escape")
const hubBox = await hub.boundingBox()
check(hubBox && hubBox.y < 200 && (await noOverflow()), "genvägarna ligger högst upp, ingen sidledsscroll", hubBox)

// ------------------------------------------------- 4. passet utan nät ---
await p.goto(base + "/klient")
const start = p.locator("[data-testid=next-workout]")
await start.waitFor({ timeout: 10_000 })
await p.waitForTimeout(2500) // passloggern laddas i förväg när appen är ledig
await ctx.setOffline(true)
await start.click()
const loggerTitle = p.locator("[data-logger-header] h1")
await loggerTitle.waitFor({ timeout: 10_000 }).catch(() => {})
check(/\/klient\/pass\//.test(p.url()) && (await loggerTitle.count()) === 1, "utan nät: Starta pass öppnar passet (ingen felsida)", p.url())
check((await p.locator("[data-testid=client-bottom-nav]").count()) === 0, "utan nät: passet i helskärm som vanligt")
const passId = p.url().split("/").pop()
const saved = await p.evaluate(([k, id]) => JSON.parse(localStorage[k]).data.workouts.some((w) => w.id === id), [KEY, passId])
check(saved, "passet finns sparat lokalt (synkas när nätet är tillbaka)", passId)
await p.locator("[data-logger-header] button[aria-label=Tillbaka]").click()
await p.waitForSelector("[data-testid=today-view]", { timeout: 10_000 }).catch(() => {})
check(p.url().endsWith("/klient") && (await p.locator("[data-testid=today-view]").count()) === 1, "utan nät: Tillbaka leder hem igen", p.url())
await start.click()
await loggerTitle.waitFor({ timeout: 10_000 }).catch(() => {})
check((await loggerTitle.count()) === 1, "utan nät: passet kan öppnas igen")
await p.goBack()
await p.waitForSelector("[data-testid=today-view]", { timeout: 10_000 }).catch(() => {})
// Från kalendern (länk) utan nät: kalendern är redan laddad i den här sessionen? Nej – byt
// flik med nät, gå offline och öppna passet därifrån.
await ctx.setOffline(false)
await p.goto(base + "/klient/kalender")
await p.waitForSelector("[data-testid=cal-panel]")
await p.waitForTimeout(2500)
await ctx.setOffline(true)
const passLink = p.locator("a[href^='/klient/pass/']").first()
if (await passLink.count()) {
  await passLink.click()
  await loggerTitle.waitFor({ timeout: 10_000 }).catch(() => {})
  check((await loggerTitle.count()) === 1, "utan nät: passlänken i kalendern fungerar")
  await p.goBack()
  await p.waitForSelector("[data-testid=cal-panel]", { timeout: 10_000 }).catch(() => {})
  check((await p.locator("[data-testid=cal-panel]").count()) === 1, "och tillbaka till kalendern")
}
await ctx.setOffline(false)
// Med nät: vanlig navigering som förut.
await p.goto(base + "/klient")
await start.waitFor()
await start.click()
await p.waitForURL(/\/klient\/pass\//)
await loggerTitle.waitFor()
check(true, "med nät: passet öppnas som vanligt")

// ------------------------------------------------ 5. felövervakningen ---
await p.goto(base + "/klient")
await p.waitForSelector("[data-testid=today-view]")
const sent = p.waitForRequest((r) => r.url().endsWith("/api/track/error") && r.method() === "POST", { timeout: 10_000 }).catch(() => null)
await p.evaluate(() => setTimeout(() => {
  throw new Error("v96-avsiktligt fel för kalle.test@exempel.se med nummer 0701234567 och id 3f2b8c1e-1234-4abc-9def-0123456789ab")
}))
const req = await sent
check(Boolean(req), "ett okänt fel rapporteras")
// Samma fel igen: skickas inte en gång till.
let again = 0
p.on("request", (r) => r.url().endsWith("/api/track/error") && again++)
await p.evaluate(() => setTimeout(() => {
  throw new Error("v96-avsiktligt fel för kalle.test@exempel.se med nummer 0701234567 och id 3f2b8c1e-1234-4abc-9def-0123456789ab")
}))
await p.waitForTimeout(800)
check(again === 0, "samma fel skickas bara en gång per sidvisning")
await p.goto(base + "/admin/fel")
await p.waitForSelector("[data-testid=admin-errors]")
const msgs = await p.locator("[data-testid=admin-error-message]").allInnerTexts()
check(msgs.some((m) => /v96-avsiktligt fel för \[e-post\] med nummer \[nr\] och id \[id\]/.test(m)), "/admin/fel visar felet, tvättat", msgs)
check(!/kalle|0701234567/.test(await p.locator("[data-testid=admin-errors]").innerText()), "inga personuppgifter i adminvyn")
check(await p.locator("nav[aria-label=Admin] a[href='/admin/fel']").count() === 1, "fliken Fel finns i adminmenyn")
// Skräp till API:t: alltid 204, inget sparas.
const junk = await p.evaluate(async () => (await fetch("/api/track/error", { method: "POST", body: "{inte json", headers: { "content-type": "application/json" } })).status)
check(junk === 204, "skräp till API:t ger 204 (aldrig ett fel hos användaren)")

check(errors.length === 0, "inga oväntade sidfel", errors)
await browser.close()
