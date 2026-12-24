#!/usr/bin/env node
// Kör e2e-testerna med rätt testserver – ett kommando i stället för att läsa
// varje tests huvudkommentar. Används lokalt och i CI (.github/workflows/ci.yml).
//
//   npm run build                       # demobygge (utan Supabase-variabler)
//   node scripts/e2e.mjs                # sviten "demo"
//   node scripts/e2e.mjs crm            # CRM-testerna mot e2e/mock-crm.mjs
//   node scripts/e2e.mjs supabase --build  # Supabase-läget mot e2e/mock-supabase.mjs (eget bygge)
//   node scripts/e2e.mjs demo v94 v95   # bara tester vars namn innehåller v94 eller v95
//   node scripts/e2e.mjs --list         # visa sviterna
//
// Sviterna startar `next start` på en ledig port med testmiljön och kör testerna
// ett i taget. Tester som sparar på servern (CRM-demon ligger i serverns minne)
// får en nystartad server var, så att ordningen aldrig spelar roll.
// Inget når internet: alla externa tjänster spelas av e2e/mock-*.mjs.
// Chromium: CHROMIUM_PATH används om den är satt (annars Playwrights egen).
import { spawn, spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import net from "node:net"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const MOCK_CRM = "http://localhost:54810"

const CRM_ENV = {
  CRM_DEMO: "1",
  CRM_FETCH_MOCK_ORIGIN: MOCK_CRM,
  CRM_MX_MOCK: "elinpt.se,viktorcoaching.se,sats.se,gymkedjan.example,karincoach.se,gmail.com,infopt.se,mikecoach.com,soderbergtraning.se,malmtraning.se",
  RESEND_API_KEY: "re_test",
  RESEND_API_BASE: MOCK_CRM,
  CRM_FROM_EMAIL: "Test på Coavira <test@mail.coavira.fit>",
  BRAVE_SEARCH_API_KEY: "test-key",
  CRM_SEARCH_API_BASE: MOCK_CRM,
  CRM_MIN_GAP_SECONDS: "20",
  CRM_JITTER_SECONDS: "0",
  CRM_WINDOW_START_HOUR: "0",
  CRM_WINDOW_END_HOUR: "24",
  CRM_SEND_WEEKENDS: "1",
  RESEND_WEBHOOK_SECRET: "whsec_dGVzdC1oZW1saWdoZXQtZm9yLWNybQ==",
  CRON_SECRET: "test-cron-secret-123456",
  APIFY_TOKEN: "apify-test-token",
  APIFY_API_BASE: MOCK_CRM,
  BOLAGSVERKET_CLIENT_ID: "bv-test",
  BOLAGSVERKET_CLIENT_SECRET: "bv-secret",
  BOLAGSVERKET_TOKEN_URL: `${MOCK_CRM}/oauth2/token`,
  BOLAGSVERKET_API_BASE: `${MOCK_CRM}/vardefulla-datamangder/v1`,
}

/** Supabase-läget: appen pratar med e2e/mock-supabase.mjs (och Stripe/Resend-mockarna). */
const SUPABASE_BUILD_ENV = { NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321", NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test" }
const SUPABASE_ENV = {
  ...SUPABASE_BUILD_ENV,
  SUPABASE_SERVICE_ROLE_KEY: "service-test",
  STRIPE_SECRET_KEY: "sk_test_mock",
  STRIPE_WEBHOOK_SECRET: "whsec_test",
  STRIPE_API_BASE: "http://localhost:54500",
  RESEND_API_KEY: "re_test",
  RESEND_API_BASE: "http://localhost:54800",
  MODERATION_TEST_BLOCK_COLOR: "ff00ff",
}

/**
 * Sviterna. `tests` är filnamn utan ".test.mjs". `fresh` = ny server före varje test,
 * `freshMocks` = nya mockar också (mock-supabase har tillstånd – så blir ordningen oviktig).
 * `buildEnv` = sviten kräver ett eget bygge med de variablerna (`--build` bygger det).
 * Tester som inte står med här kräver ett eget bygge eller egna mockar – se
 * huvudkommentaren i testfilen (Supabase-läget, Stripe, RevenueCat m.fl.).
 */
const SUITES = {
  demo: {
    env: { CRM_DEMO: "1", MODERATION_TEST_BLOCK_COLOR: "ff00ff", OPENFOODFACTS_BASE_URL: "http://localhost:54400" },
    mocks: ["e2e/mock-openfoodfacts.mjs"],
    tests: [
      "calendar", "connect-onboarding-demo", "demo-mode", "landing", "seo",
      "v2-features", "v5-coavira", "v10-ux", "v11-tjanster", "v12-multi-pt", "v13-pass-profil-kost",
      "v14-regler", "v15-app-demo", "v16-varukorg-boost", "v18-plus-referral", "v19-ovningar-ptkod",
      "v20-lansering", "v22-app-checkout", "v23-safe-area", "v24-loggning", "v26-receptbibliotek",
      "v27-recept-ui", "v29-filter-mealprep-mallar", "v30-mal-intro", "v31-intro-demo", "v32-traning-demo",
      "v34-demo", "v35-demo", "v37-mobil", "v38-ovningar", "v39-styrka", "v40-framsteg", "v42-chatt-kost",
      "v43-passbyggare", "v46-mikro", "v51-plattform", "v52-navigering", "v56-ux", "v58-i18n-traning",
      "v59-delad-passbyggare", "v60-videoguide", "v63-vikt", "v65-communityregler", "v67-kost-smooth",
      "v68-traning-smooth", "v69-meny-tangentbord", "v70-laddningsskarm", "v73-passtimer-ljud",
      "v75-friskvard", "v76-pt-onboarding", "v81-aktivering", "v87-budget-mobil",
      "v88-start-roller", "v89-mal-kost-layout", "v93-hyrox", "v94-hemskarm", "v95-extern-kalender", "v96-kvalitet", "v96-a11y", "v100-vantelista",
    ],
  },
  crm: {
    env: CRM_ENV,
    mocks: ["e2e/mock-crm.mjs"],
    fresh: true,
    tests: ["v47-crm", "v49-instagram", "v50-prospektering", "v53-crm-konvertering", "v54-berikning", "v55-granskning", "v82-analytics", "v90-crm-mailat"],
  },
  supabase: {
    env: SUPABASE_ENV,
    buildEnv: SUPABASE_BUILD_ENV,
    testEnv: { SUPABASE_MODE: "1" },
    mocks: ["e2e/mock-supabase.mjs", "e2e/mock-stripe.mjs", "e2e/mock-resend.mjs"],
    fresh: true,
    freshMocks: true,
    tests: [
      "supabase-mode", "v16-supabase", "v18-supabase", "v19-supabase", "v20-supabase", "v29-supabase", "v30-supabase",
      "v35-supabase", "v36-supabase", "v65-supabase", "v71-start-inloggning", "v80-valkommen-tillbaka", "v81-supabase",
    ],
  },
}

const args = process.argv.slice(2)
if (args.includes("--list")) {
  for (const [name, s] of Object.entries(SUITES)) console.log(`${name} (${s.tests.length}): ${s.tests.join(" ")}`)
  const listed = new Set(Object.values(SUITES).flatMap((s) => s.tests))
  const other = readdirSync(path.join(root, "e2e")).filter((f) => f.endsWith(".test.mjs")).map((f) => f.replace(".test.mjs", "")).filter((t) => !listed.has(t))
  console.log(`\negen uppstart (se testfilen): ${other.join(" ")}`)
  process.exit(0)
}
const suiteName = args[0] && !args[0].startsWith("-") && SUITES[args[0]] ? args.shift() : "demo"
const suite = SUITES[suiteName]
const filters = args.filter((a) => !a.startsWith("-"))
const tests = suite.tests.filter((t) => !filters.length || filters.some((f) => t.includes(f)))
const missing = tests.filter((t) => !existsSync(path.join(root, "e2e", `${t}.test.mjs`)))
if (missing.length) {
  console.error(`Saknade testfiler: ${missing.join(", ")}`)
  process.exit(2)
}
// Vilket bygge som ligger i .next (demo eller supabase): Supabase-adressen bakas in i bygget.
const MARK = path.join(root, ".next", "E2E_BUILD")
const want = suite.buildEnv ? suiteName : "demo"
if (args.includes("--build")) {
  console.log(`Bygger för sviten "${want}" …`)
  const env = { ...process.env, ...(suite.buildEnv ?? {}) }
  if (!suite.buildEnv) for (const k of Object.keys(SUPABASE_BUILD_ENV)) delete env[k]
  const r = spawnSync("npx", ["next", "build"], { cwd: root, env, stdio: "inherit" })
  if (r.status !== 0) process.exit(r.status ?? 1)
  // Märket gäller just det här bygget: ett senare `npm run build` (nytt BUILD_ID) räknas som demo.
  writeFileSync(MARK, `${want}:${readFileSync(path.join(root, ".next", "BUILD_ID"), "utf8").trim()}`)
}
if (!existsSync(path.join(root, ".next", "BUILD_ID"))) {
  console.error(`Inget bygge hittades – kör \`node scripts/e2e.mjs ${suiteName} --build\` (eller \`npm run build\` för demo).`)
  process.exit(2)
}
const buildId = readFileSync(path.join(root, ".next", "BUILD_ID"), "utf8").trim()
const [marked, markedId] = existsSync(MARK) ? readFileSync(MARK, "utf8").trim().split(":") : []
const have = marked && markedId === buildId ? marked : "demo"
if (have !== want) {
  console.error(`Bygget i .next är för "${have}", sviten "${suiteName}" behöver "${want}" – kör \`node scripts/e2e.mjs ${suiteName} --build\`.`)
  process.exit(2)
}

const children = new Set()
const start = (cmd, argv, env = {}, quiet = true) => {
  const child = spawn(cmd, argv, { cwd: root, env: { ...process.env, ...env }, stdio: quiet ? ["ignore", "pipe", "pipe"] : "inherit", detached: true })
  children.add(child)
  child.on("exit", () => children.delete(child))
  let log = ""
  child.stdout?.on("data", (d) => (log = (log + d).slice(-60_000)))
  child.stderr?.on("data", (d) => (log = (log + d).slice(-60_000)))
  child.log = () => log
  return child
}
const stop = async (child) => {
  if (!child || child.exitCode !== null) return
  try {
    process.kill(-child.pid, "SIGTERM")
  } catch {
    // redan borta
  }
  await new Promise((r) => {
    const t = setTimeout(() => {
      try {
        process.kill(-child.pid, "SIGKILL")
      } catch {
        // redan borta
      }
      r()
    }, 5000)
    child.once("exit", () => {
      clearTimeout(t)
      r()
    })
  })
}
const cleanup = async () => Promise.all([...children].map(stop))
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => cleanup().then(() => process.exit(130)))

const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer().listen(0, () => {
      const { port } = s.address()
      s.close(() => resolve(port))
    })
  })
const waitFor = async (url, child, ms = 60_000) => {
  const until = Date.now() + ms
  while (Date.now() < until) {
    if (child.exitCode !== null) throw new Error(`servern avslutades:\n${child.log()}`)
    try {
      const res = await fetch(url)
      if (res.status < 500) return
    } catch {
      // inte uppe än
    }
    await new Promise((r) => setTimeout(r, 300))
  }
  throw new Error(`${url} svarade inte inom ${ms / 1000} s:\n${child.log()}`)
}
const startServer = async () => {
  const port = await freePort()
  const server = start("npx", ["next", "start", "-p", String(port)], suite.env)
  await waitFor(`http://localhost:${port}/`, server)
  return { server, base: `http://localhost:${port}` }
}
const runTest = (name, base) =>
  new Promise((resolve) => {
    const t0 = Date.now()
    const child = start("node", [`e2e/${name}.test.mjs`], { ...(suite.testEnv ?? {}), BASE_URL: base })
    const timer = setTimeout(() => stop(child), 5 * 60_000)
    child.on("exit", (code) => {
      clearTimeout(timer)
      const out = child.log()
      const fails = out.split("\n").filter((l) => l.startsWith("FAIL"))
      const oks = out.split("\n").filter((l) => l.startsWith("ok")).length
      resolve({ name, code, ok: code === 0 && fails.length === 0, oks, fails, out, secs: Math.round((Date.now() - t0) / 1000) })
    })
  })

const results = []
try {
  let mocks = []
  const startMocks = async () => {
    await Promise.all(mocks.map(stop))
    mocks = []
    for (const m of suite.mocks ?? []) {
      const mock = start("node", [m])
      mocks.push(mock)
      await new Promise((r) => setTimeout(r, 500))
      if (mock.exitCode !== null) throw new Error(`${m} startade inte:\n${mock.log()}`)
    }
  }
  await startMocks()
  let shared = suite.fresh ? null : await startServer()
  console.log(`Svit "${suiteName}": ${tests.length} tester${suite.fresh ? " (ny server per test)" : ""}\n`)
  for (const name of tests) {
    if (suite.freshMocks && results.length) await startMocks()
    const srv = suite.fresh ? await startServer() : shared
    const r = await runTest(name, srv.base)
    results.push(r)
    console.log(`${r.ok ? "✓" : "✗"} ${name.padEnd(30)} ${String(r.oks).padStart(3)} ok${r.fails.length ? `, ${r.fails.length} fel` : ""}  ${r.secs} s`)
    if (!r.ok) {
      // FAIL-raderna, annars felet: meddelandet, var i testet det small och slutet av loggen.
      const lines = r.out.split("\n")
      const crash = lines.filter((l) => /^\w*Error\b|^\S+: .*Timeout|\.test\.mjs:\d+/.test(l.trim())).slice(0, 6)
      const tail = r.fails.length ? r.fails.join("\n") : [...crash, "…", ...lines.filter((l) => l.trim() && !/^\s+(-|')/.test(l)).slice(-6)].join("\n")
      console.log(tail.replace(/^/gm, "    "))
    }
    if (suite.fresh) await stop(srv.server)
    // Servern dog under testet: starta om så att resten ändå körs.
    else if (shared.server.exitCode !== null) shared = await startServer()
  }
} finally {
  await cleanup()
}
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} gröna${failed.length ? ` – röda: ${failed.map((r) => r.name).join(", ")}` : ""}`)
process.exit(failed.length ? 1 : 0)
