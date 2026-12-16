// E2E för v94 i demoläge (mobil 390 px): hemskärmen i ordning (pass/vila →
// kostcirkeln → vatten → aktivitet → sömn), kostcirkeln med P/K/F, sömnen som
// suddig Plus-bricka utan Plus, kalendern som på landningssidan (veckorutnät och
// passgräns) och Hyrox: genväg från hemskärmen och ett upplägg som går att ändra.
//   BASE_URL=http://localhost:3000 node e2e/v94-hemskarm.test.mjs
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

// ------------------------------------------------------- 1. hemskärmen ---
await p.goto(base + "/klient")
await p.waitForSelector("[data-testid=today-view]")
const order = await p.evaluate(() => {
  const ids = ["today-training", "nutrition-shortcut", "water-tracker", "activity-card"]
  const tops = ids.map((id) => document.querySelector(`[data-testid=today-view] [data-testid=${id}]`)?.getBoundingClientRect().top ?? -1)
  const sleep = [...document.querySelectorAll("[data-testid=today-view] h2")].find((h) => /Sömn/.test(h.textContent ?? ""))?.getBoundingClientRect().top ?? -1
  return [...tops, sleep]
})
check(order.every((t) => t >= 0) && order.every((t, i) => i === 0 || t > order[i - 1]), "ordning: pass → kost → vatten → aktivitet → sömn", order)
check((await p.locator("[data-testid=today-training]").getAttribute("data-state")) === "train" && (await p.locator("[data-testid=next-workout]").innerText()).includes("Starta pass"), "med upplägg: Pass idag + Starta pass")
check((await p.locator("[data-testid=kcal-ring]").count()) === 1, "kostcirkeln finns")
const macros = await p.locator("[data-testid^=ring-macro-]").allInnerTexts()
check(macros.length === 3 && /Protein/.test(macros[0]) && /Kolhydrater/.test(macros[1]) && /Fett/.test(macros[2]), "kostcirkeln visar Protein, Kolhydrater och Fett", macros)
check((await p.locator("[data-testid=nutrition-log]").getAttribute("href")) === "/klient/kost", "Logga öppnar Kost")
check(await noOverflow(), "ingen sidledsscroll på 390 px")

// Utan upplägg: bara Logga eget pass + Upplägg.
await p.evaluate(() => {
  const s = JSON.parse(localStorage["coavira:demo:v5"])
  s.data.activeSplits = []
  localStorage["coavira:demo:v5"] = JSON.stringify(s)
})
await p.reload()
await p.waitForSelector("[data-testid=today-training][data-state=none]")
check(await p.locator("[data-testid=today-training] button:has-text('Logga eget pass')").isVisible(), "utan upplägg: Logga eget pass")
check((await p.locator("[data-testid=next-workout]").count()) === 0 && (await p.locator("[data-testid=open-schedule]").isVisible()), "utan upplägg: ingen Starta pass, bara vägen till uppläggen")

// Utan Plus: sömnen är en suddig bricka som syns.
await p.evaluate(() => {
  const s = JSON.parse(localStorage["coavira:demo:v5"])
  s.data.accounts.c1.plusUntil = undefined
  s.data.accounts.c1.plusLifetime = false
  localStorage["coavira:demo:v5"] = JSON.stringify(s)
})
await p.reload()
const lock = p.locator("[data-testid=plus-lock][data-feature=sleep]")
await lock.waitFor({ timeout: 5000 }).catch(() => {})
{
  check((await lock.getAttribute("data-variant")) === "teaser" && (await lock.isVisible()), "utan Plus: sömnen är en suddig, synlig bricka")
  await lock.locator("> button").click()
  await p.waitForSelector("[role=dialog]")
  check(true, "brickan öppnar Plus")
  await p.keyboard.press("Escape")
}

// ------------------------------------------------------- 2. kalendern ---
await p.goto(base + "/klient/kalender")
await p.waitForSelector("[data-testid=cal-panel]")
check(/Den här veckan/.test(await p.locator("[data-testid=cal-panel]").innerText()), "panelen heter Den här veckan (som på landningssidan)")
check((await p.locator("[data-testid=cal-tile]").count()) > 0, "pass som brickor i veckorutnätet", await p.locator("[data-testid=cal-tile]").count())
check((await p.locator("[role=tab]").count()) === 2, "vecka/lista som växel i panelen")
check((await p.locator("[data-testid=session-limit]").count()) === 1 && /av \d+ pass bokade/.test(await p.locator("[data-testid=session-limit]").innerText()), "passgränsen som på landningssidan")
check(await noOverflow(), "kalendern: ingen sidledsscroll")

// ---------------------------------------------------------- 3. Hyrox ---
await p.goto(base + "/klient")
await p.click("[data-testid=home-hyrox]")
await p.waitForURL(/\/klient\/hyrox$/)
await p.waitForSelector("[data-testid=hyrox-setup]")
check(true, "Hyrox-tid nås med ett tryck från hemskärmen")
await p.click("[data-testid=hyrox-format-half]")
await p.click("[data-testid=hyrox-edit]")
await p.waitForSelector("[data-testid=hyrox-editor]")
const rows = () => p.locator("[data-testid=hyrox-edit-row]").count()
check((await rows()) === 8, "halv simulering: 8 delar att ändra")
await p.locator("[data-testid=hyrox-run-m]").first().selectOption("500")
await p.locator("[data-testid=hyrox-remove]").last().click()
await p.click("[data-testid=hyrox-add-run]")
await p.locator("[data-testid=hyrox-add-station]").selectOption("wall_balls")
check((await rows()) === 9, "ta bort och lägg till delar")
await p.locator("[data-testid=hyrox-station-amount]").last().fill("30 reps")
await p.click("[data-testid=hyrox-edit]")
check((await p.locator("[data-testid=hyrox-format-custom]").getAttribute("aria-checked")) === "true", "ändringen blir Eget upplägg")
const planText = await p.locator("[data-testid=hyrox-plan]").innerText()
check(/500 m/.test(planText) && /30 reps/.test(planText) && /9 delar/.test(planText), "upplägget visar ändringarna", planText)
await p.reload()
await p.waitForSelector("[data-testid=hyrox-format-custom]")
check(true, "eget upplägg sparas till nästa gång")
await p.click("[data-testid=hyrox-format-custom]")
await p.click("[data-testid=hyrox-start]")
await p.waitForSelector("[data-testid=hyrox-current]")
check(/500 m/.test(await p.locator("[data-testid=hyrox-current]").innerText()), "klockan följer det egna upplägget")
await p.click("[data-testid=hyrox-abort]")
check(errors.length === 0, "inga sidfel", errors)
await browser.close()
if (!process.exitCode) console.log("\nV94 E2E GODKÄND")
