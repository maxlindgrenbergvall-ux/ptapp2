// Dev Helper (v83): letar efter hemligheter som checkats in i repot.
//   node scripts/devhelper/scan-secrets.mjs [--json]
// Skannar alla spårade filer (git ls-files). Värdet skrivs aldrig ut – bara fil,
// rad och typ. Testvärden (sk_test_mock, whsec_test, re_test …) godtas.
import { execFileSync } from "node:child_process"
import { readFileSync, statSync } from "node:fs"

export const RULES = [
  { name: "Stripe live-nyckel", re: /\b(sk|rk)_live_[0-9a-zA-Z]{16,}/ },
  { name: "Stripe webhook-hemlighet", re: /\bwhsec_[0-9a-zA-Z]{24,}/ },
  { name: "Supabase secret key", re: /\bsb_secret_[0-9a-zA-Z_-]{16,}/ },
  { name: "Resend-nyckel", re: /\bre_[0-9a-zA-Z]{8,}_[0-9a-zA-Z]{16,}/ },
  { name: "Slack-webhook", re: /hooks\.slack\.com\/services\/T[0-9A-Z]{6,}\/B[0-9A-Z]{6,}\/[0-9a-zA-Z]{20,}/ },
  { name: "Slack-token", re: /\bxox[abprs]-[0-9A-Za-z-]{20,}/ },
  { name: "GitHub-token", re: /\b(ghp|gho|ghs|ghu|github_pat)_[0-9A-Za-z_]{30,}/ },
  { name: "AWS-nyckel", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "Google API-nyckel", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: "Privat nyckel", re: /-----BEGIN (RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----/ },
  { name: "RevenueCat hemlig nyckel", re: /\bsk_[0-9a-zA-Z]{30,}\b/ },
  { name: "Apple/Google tjänstkonto", re: /"private_key_id"\s*:\s*"[0-9a-f]{20,}"/ },
]

/** JWT med role service_role (Supabase) – den nyckeln får aldrig finnas i koden. */
function serviceRoleJwt(line) {
  for (const m of line.matchAll(/\beyJ[0-9A-Za-z_-]{10,}\.(eyJ[0-9A-Za-z_-]{10,})\.[0-9A-Za-z_-]{10,}/g)) {
    try {
      if (JSON.parse(Buffer.from(m[1], "base64url").toString()).role === "service_role") return true
    } catch {}
  }
  return false
}

const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|zip|gz|woff2?|ttf|otf|mp4|mov|webm|mp3|wav|jar|keystore|p12|aab|apk|ipa)$/i
const SKIP = [/^package-lock\.json$/, /^scripts\/devhelper\/scan-secrets\.mjs$/, /^e2e\/devhelper\.unit\.mjs$/]

/** Uppenbara testvärden (t.ex. whsec_ + base64 av "test-…") räknas inte. */
function isTestValue(match) {
  if (/test|mock|example|dummy|placeholder|x{8,}/i.test(match)) return true
  const b64 = match.split("_").pop() ?? ""
  try {
    return /test|mock|example/i.test(Buffer.from(b64, "base64").toString("utf8"))
  } catch {
    return false
  }
}

export function scanText(path, text) {
  const findings = []
  text.split("\n").forEach((line, i) => {
    for (const r of RULES) {
      const m = line.match(r.re)
      if (m && !isTestValue(m[0])) findings.push({ path, line: i + 1, rule: r.name })
    }
    if (serviceRoleJwt(line)) findings.push({ path, line: i + 1, rule: "Supabase service_role-JWT" })
  })
  return findings
}

export function scanRepo(cwd = process.cwd()) {
  const files = execFileSync("git", ["ls-files", "-z"], { cwd, encoding: "utf8" }).split("\0").filter(Boolean)
  const findings = []
  // Miljöfiler får inte vara incheckade (mallar som .env.example går bra).
  for (const f of files) if (/(^|\/)\.env(\..+)?$/.test(f) && !/\.(example|sample|template)$/.test(f)) findings.push({ path: f, line: 0, rule: "Incheckad .env-fil" })
  for (const f of files) {
    if (BINARY.test(f) || SKIP.some((s) => s.test(f))) continue
    try {
      if (statSync(`${cwd}/${f}`).size > 2_000_000) continue
      findings.push(...scanText(f, readFileSync(`${cwd}/${f}`, "utf8")))
    } catch {}
  }
  return { files: files.length, findings }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = scanRepo()
  if (process.argv.includes("--json")) console.log(JSON.stringify(r))
  else {
    for (const f of r.findings) console.log(`${f.path}:${f.line}  ${f.rule}`)
    console.log(r.findings.length ? `\n${r.findings.length} möjliga hemligheter i ${r.files} filer` : `Inga hemligheter hittades (${r.files} filer)`)
  }
  process.exit(r.findings.length ? 1 : 0)
}
