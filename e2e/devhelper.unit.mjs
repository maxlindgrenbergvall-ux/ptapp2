// Enhetstester för Dev Helper-skripten (v83).
//   node e2e/devhelper.unit.mjs
import { missingHeaders } from "../scripts/devhelper/http-checks.mjs"
import { buildEvent, newVersionHeadings, sectionOf } from "../scripts/devhelper/patch-notes.mjs"
import { issueBody } from "../scripts/devhelper/report.mjs"
import { auditSummary, dbSummary } from "../scripts/devhelper/run-checks.mjs"
import { scanText } from "../scripts/devhelper/scan-secrets.mjs"
import { devlogUrl, isSlackWebhook, markdownToMrkdwn, sections } from "../scripts/devhelper/slack.mjs"

let failed = 0
const check = (ok, name, detail) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === undefined ? "" : ` → ${JSON.stringify(detail)}`}`)
  if (!ok) failed++
}
const json = (x) => JSON.stringify(x)

// Slack
check(isSlackWebhook("https://hooks.slack.com/services/T1/B2/abc") && !isSlackWebhook("https://evil.example/services/x") && !isSlackWebhook(undefined), "isSlackWebhook")
check(markdownToMrkdwn("## Rubrik\n- **fet** punkt\n  - under\n[länk](https://x.se) a<b") === "*Rubrik*\n• *fet* punkt\n    ◦ under\n<https://x.se|länk> a&lt;b", "markdownToMrkdwn", markdownToMrkdwn("## Rubrik\n- **fet** punkt\n  - under\n[länk](https://x.se) a<b"))
check(markdownToMrkdwn("Se [guiden](docs/slack/README.md).", { linkBase: "https://github.com/o/r/blob/abc" }) === "Se <https://github.com/o/r/blob/abc/docs/slack/README.md|guiden>.", "relativa länkar → GitHub")
const long = Array.from({ length: 400 }, (_, i) => `rad ${i} ${"x".repeat(40)}`).join("\n")
const sec = sections(long, 3)
check(sec.blocks.length === 3 && sec.truncated && sec.blocks.every((b) => b.text.text.length <= 2900), "sections delar och förkortar")

// Patchnoteringar
check(json(newVersionHeadings("+## Nytt i v83: Slack\n ## Nytt i v82: x\n-## Nytt i v1\n+text")) === json(["## Nytt i v83: Slack"]), "newVersionHeadings")
// v96: historiken flyttad från README.md till CHANGELOG.md – bara den verkligt nya rubriken räknas.
check(json(newVersionHeadings("+## Nytt i v96: Kvalitet\n+## Nytt i v95: x\n+## Nytt i v2\n-## Nytt i v95: x\n-## Nytt i v2")) === json(["## Nytt i v96: Kvalitet"]), "flyttade rubriker är inte nya")
const readme = "# App\n\n## Nytt i v83: Slack\n\nBottar.\n- en\n\n## Nytt i v82: x\nGammalt"
check(sectionOf(readme, "## Nytt i v83: Slack") === "Bottar.\n- en", "sectionOf", sectionOf(readme, "## Nytt i v83: Slack"))
check(sectionOf(readme, "## Saknas") === null, "sectionOf saknas")
const commits = [{ sha: "a".repeat(40), subject: "v83: <bottar>" }]
const rel = buildEvent({ heading: "## Nytt i v83: Slack", body: "Bottar **nu**.", commits, repoUrl: "https://github.com/o/r", after: "b".repeat(40) })
check(rel.type === "release" && rel.title === "v83: Slack" && rel.body === "Bottar *nu*." && rel.commit === "b".repeat(40), "version → devlog-händelse", rel)
check(rel.items[0].url === `https://github.com/o/r/commit/${"a".repeat(40)}` && rel.items[0].text === "v83: <bottar>", "commits som punkter (escapas av servern)")
const plain = buildEvent({ heading: null, body: null, commits, repoUrl: "https://github.com/o/r", after: "b".repeat(40) })
check(plain.type === "changes" && plain.title === "1 ny ändring på main" && plain.items.length === 1, "ändringar utan avsnitt", plain)
check(devlogUrl("https://crm.example/api/crm/security-report") === "https://crm.example/api/crm/devlog", "devlog-adressen härleds")
check(devlogUrl("http://crm.example/x") === null && devlogUrl("") === null, "bara https")

// Hemligheter (testvärdena byggs ihop så att filen själv inte innehåller dem)
const live = "sk_" + "live_" + "4eC39HqLyjWDarjtT1zdp7dc"
check(scanText("x.ts", `const k = "${live}"`).some((f) => f.rule.includes("Stripe")), "hittar Stripe-nyckel")
check(scanText("x.ts", "https://hooks.slack.com/" + "services/T01QWERTYU/B02ASDFGHJ/" + "aZ3kP9qW2xL7mN4vB8cR1tY6").length > 0, "hittar Slack-webhook")
check(scanText("x.ts", `const k = process.env.STRIPE_SECRET_KEY`).length === 0, "env-referens är ok")
check(scanText("x.ts", "-----BEGIN " + "PRIVATE KEY-----").length > 0, "hittar privat nyckel")

// Kontrollerna
check(json(auditSummary({ metadata: { vulnerabilities: { high: 1, critical: 1, moderate: 3, total: 5 } }, vulnerabilities: { a: { severity: "high" }, b: { severity: "critical" }, c: { severity: "moderate" } } })) === json({ serious: 2, names: ["a", "b"], total: 5 }), "auditSummary")
check(auditSummary({}).serious === 0, "auditSummary tomt")
check(json(dbSummary("  ok 1\n  ok 2\n", 0)) === json({ ok: 2, fail: null, passed: true }), "dbSummary grönt")
check(dbSummary("  ok 1\nFAIL: läcka\n", 1).fail === "läcka" && !dbSummary("  ok 1\nFAIL: läcka\n", 1).passed, "dbSummary fel")
const good = new Headers({ "strict-transport-security": "max-age=63072000", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "strict-origin" })
check(missingHeaders(good).length === 0, "headers ok")
check(json(missingHeaders(new Headers({ "strict-transport-security": "max-age=60", "content-security-policy": "frame-ancestors 'none'" }))) === json(["HSTS", "nosniff", "Referrer-Policy"]), "saknade headers", missingHeaders(new Headers({ "strict-transport-security": "max-age=60", "content-security-policy": "frame-ancestors 'none'" })))

// Rapporten
const fail = { status: "fail", checks: [{ name: "npm audit", status: "fail", detail: "1 high | x" }, { name: "RLS", status: "pass" }] }
check(issueBody(fail, "https://gh/run").includes("1 high \\| x"), "ärendet escapar |")

console.log(failed ? `\n${failed} fel` : "\nAlla Dev Helper-tester ok")
process.exit(failed ? 1 : 0)
