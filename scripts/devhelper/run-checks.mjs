// Dev Helper (v83): kör alla säkerhetskontroller och skriver resultatet som JSON.
//   node scripts/devhelper/run-checks.mjs <resultat.json> [--offline] [--no-db]
// Kontroller:
//   1. npm audit – kända sårbarheter (high/critical) i paketen appen kör med
//   2. hemligheter – nycklar eller .env-filer i repot
//   3. RLS och databasregler – hela scripts/test-db.sh mot en lokal Postgres
//   4. typkontroll – next typegen + tsc
//   5. den publika sajten – headers, TLS, adminpanelen, SPF/DMARC/DKIM (passivt)
import { spawnSync } from "node:child_process"
import { writeFileSync } from "node:fs"

import { runHttpChecks } from "./http-checks.mjs"
import { scanRepo } from "./scan-secrets.mjs"

const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, timeout: 20 * 60_000, ...opts })
  return { code: r.status ?? 1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` }
}

/** npm audit --json → antal high/critical. */
export function auditSummary(json) {
  const v = json?.metadata?.vulnerabilities ?? {}
  const serious = (v.high ?? 0) + (v.critical ?? 0)
  const names = Object.entries(json?.vulnerabilities ?? {})
    .filter(([, x]) => x.severity === "high" || x.severity === "critical")
    .map(([n]) => n)
  return { serious, names, total: v.total ?? 0 }
}

/** test-db.sh → antal ok och första felet. */
export function dbSummary(out, code) {
  const ok = (out.match(/^\s+ok\b/gm) ?? []).length
  const fail = out.match(/FAIL:?\s*(.*)/)?.[1] ?? out.match(/ERROR:\s*(.*)/)?.[1] ?? null
  return { ok, fail, passed: code === 0 && !fail }
}

async function main() {
  const [outFile = "security-results.json"] = process.argv.slice(2).filter((a) => !a.startsWith("--"))
  const offline = process.argv.includes("--offline")
  const noDb = process.argv.includes("--no-db")
  const checks = []
  const add = (name, status, detail) => {
    checks.push({ name, status, ...(detail ? { detail: String(detail).slice(0, 480) } : {}) })
    console.log(`${status === "pass" ? "✓" : status === "skip" ? "–" : "✗"} ${name}${detail ? ` – ${detail}` : ""}`)
  }

  const audit = run("npm", ["audit", "--omit=dev", "--json"])
  try {
    const s = auditSummary(JSON.parse(audit.out.slice(audit.out.indexOf("{"))))
    add("npm audit", s.serious === 0 ? "pass" : "fail", s.serious ? `${s.serious} high/critical: ${s.names.slice(0, 8).join(", ")}` : s.total ? `${s.total} med lägre risk` : "inga kända sårbarheter")
  } catch {
    add("npm audit", offline ? "skip" : "fail", "kunde inte läsa resultatet")
  }

  const secrets = scanRepo()
  add("Hemligheter i repot", secrets.findings.length ? "fail" : "pass",
    secrets.findings.length ? secrets.findings.slice(0, 5).map((f) => `${f.path}:${f.line} (${f.rule})`).join(", ") : `${secrets.files} filer`)

  if (noDb || !process.env.PGHOST) add("RLS och databasregler", "skip", "ingen Postgres")
  else {
    const db = run("bash", ["scripts/test-db.sh"])
    const s = dbSummary(db.out, db.code)
    add("RLS och databasregler", s.passed ? "pass" : "fail", s.passed ? `${s.ok} kontroller` : (s.fail ?? `avslutades med kod ${db.code}`))
  }

  // PageProps/LayoutProps m.fl. genereras av Next (.next/types) – i CI finns inget bygge.
  const typegen = run("npx", ["next", "typegen"])
  if (typegen.code !== 0) console.log(typegen.out.slice(-800))
  const tsc = run("npx", ["tsc", "--noEmit", "-p", "."])
  add("Typkontroll", tsc.code === 0 ? "pass" : "fail", tsc.code === 0 ? null : tsc.out.split("\n").find((l) => l.includes("error")) ?? "fel")

  if (offline) add("Publika sajten", "skip", "offline")
  else
    for (const c of await runHttpChecks()) {
      checks.push(c)
      console.log(`${c.status === "pass" ? "✓" : "✗"} ${c.name}${c.detail ? ` – ${c.detail}` : ""}`)
    }

  const status = checks.some((c) => c.status === "fail") ? "fail" : "pass"
  writeFileSync(outFile, JSON.stringify({ status, checks, at: new Date().toISOString() }, null, 2))
  console.log(`\n${status === "pass" ? "Allt grönt" : "MISSLYCKADES"} – ${outFile}`)
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
