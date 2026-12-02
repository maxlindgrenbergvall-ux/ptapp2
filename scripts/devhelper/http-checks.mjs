// Dev Helper (v83): passiva kontroller av den publika sajten – vanliga
// GET-anrop och DNS-uppslag, inga attacker eller skanningar.
//   node scripts/devhelper/http-checks.mjs [--json]
// SECURITY_CHECK_URLS   – kommaseparerade adresser (standard: https://coavira.fit,https://ptapp2.vercel.app)
// SECURITY_CHECK_DOMAIN – domänen för e-postkontrollerna (standard: coavira.fit)
import { promises as dns } from "node:dns"
import tls from "node:tls"

const REQUIRED_HEADERS = [
  { name: "HSTS", test: (h) => /max-age=\d{7,}/.test(h.get("strict-transport-security") ?? "") },
  { name: "nosniff", test: (h) => (h.get("x-content-type-options") ?? "").toLowerCase() === "nosniff" },
  { name: "skydd mot iframe", test: (h) => /deny|sameorigin/i.test(h.get("x-frame-options") ?? "") || /frame-ancestors/i.test(h.get("content-security-policy") ?? "") },
  { name: "Referrer-Policy", test: (h) => Boolean(h.get("referrer-policy")) },
]

/** Säkerhetsheaders på ett svar → saknade. */
export const missingHeaders = (headers) => REQUIRED_HEADERS.filter((r) => !r.test(headers)).map((r) => r.name)

async function get(url, init = {}) {
  return fetch(url, { redirect: "manual", signal: AbortSignal.timeout(15_000), headers: { "user-agent": "CoaviraDevHelper/1.0 (säkerhetskontroll)" }, ...init })
}

function certDaysLeft(host) {
  return new Promise((resolve, reject) => {
    const socket = tls.connect({ host, port: 443, servername: host, timeout: 10_000 }, () => {
      const cert = socket.getPeerCertificate()
      socket.end()
      if (!cert?.valid_to) return reject(new Error("inget certifikat"))
      resolve(Math.floor((Date.parse(cert.valid_to) - Date.now()) / 86_400_000))
    })
    socket.on("error", reject)
    socket.on("timeout", () => socket.destroy(new Error("timeout")))
  })
}

const txt = async (name) => (await dns.resolveTxt(name).catch(() => [])).map((r) => r.join(""))

export async function runHttpChecks({
  urls = (process.env.SECURITY_CHECK_URLS ?? "https://coavira.fit,https://ptapp2.vercel.app").split(",").map((s) => s.trim()).filter(Boolean),
  domain = process.env.SECURITY_CHECK_DOMAIN ?? "coavira.fit",
  dnsChecks = true,
} = {}) {
  const results = []
  const add = (name, ok, detail) => results.push({ name, status: ok ? "pass" : "fail", ...(detail ? { detail } : {}) })
  for (const base of urls) {
    const host = new URL(base).host
    try {
      const res = await get(base)
      const missing = missingHeaders(res.headers)
      add(`Headers ${host}`, missing.length === 0 && res.status < 500, missing.length ? `saknas: ${missing.join(", ")}` : `HTTP ${res.status}`)
    } catch (e) {
      add(`Headers ${host}`, false, `nås inte: ${e.message}`)
    }
    if (base.startsWith("https://")) {
      try {
        const days = await certDaysLeft(new URL(base).hostname)
        add(`TLS ${host}`, days >= 14, `${days} dagar kvar`)
      } catch (e) {
        add(`TLS ${host}`, false, e.message)
      }
    }
  }
  // Adminpanelen och admin-API:t får aldrig svara med innehåll utan inloggning.
  const app = urls.find((u) => !/coavira\.fit$/.test(new URL(u).hostname)) ?? urls[0]
  if (app) {
    try {
      const page = await get(`${app}/admin`)
      add("Admin dold utan inloggning", page.status === 404 || (page.status >= 300 && page.status < 400), `HTTP ${page.status}`)
      const api = await get(`${app}/api/admin/crm`)
      add("Admin-API kräver inloggning", [401, 403, 404, 405].includes(api.status), `HTTP ${api.status}`)
    } catch (e) {
      add("Admin dold utan inloggning", false, e.message)
    }
  }
  if (dnsChecks && domain) {
    const spf = (await txt(domain)).find((r) => r.startsWith("v=spf1"))
    add("SPF", Boolean(spf), spf ?? "ingen SPF-post")
    const dmarc = (await txt(`_dmarc.${domain}`)).find((r) => r.startsWith("v=DMARC1"))
    add("DMARC", Boolean(dmarc), dmarc ? (dmarc.match(/p=\w+/)?.[0] ?? "") : "ingen DMARC-post")
    const dkim = (await txt(`google._domainkey.${domain}`)).find((r) => r.includes("v=DKIM1") || r.includes("p="))
    add("DKIM (Google Workspace)", Boolean(dkim), dkim ? "google._domainkey finns" : "google._domainkey saknas – starta DKIM i Google Admin")
  }
  return results
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await runHttpChecks()
  if (process.argv.includes("--json")) console.log(JSON.stringify(r))
  else for (const c of r) console.log(`${c.status === "pass" ? "✓" : "✗"} ${c.name}${c.detail ? ` – ${c.detail}` : ""}`)
  process.exit(r.some((c) => c.status === "fail") ? 1 : 0)
}
