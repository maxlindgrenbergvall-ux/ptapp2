// Dev Helper (v83): rapporterar säkerhetskontrollerna.
//   node scripts/devhelper/report.mjs <resultat.json> [--dry-run]
// - Slack (SLACK_DEV_WEBHOOK_URL): vid fel, när det blir grönt igen och en
//   sammanfattning på måndagar (eller vid manuell körning).
// - GitHub: ett ärende märkt "security-check" öppnas vid fel (nya fel läggs
//   till som kommentar) och stängs när kontrollerna går igenom (gh + GH_TOKEN).
// - Adminpanelen: POST till SECURITY_REPORT_URL med SECURITY_REPORT_SECRET –
//   en röd varning visas tills det är grönt igen.
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"

import { esc, postSlack } from "./slack.mjs"

const LABEL = "security-check"
const icon = (s) => (s === "pass" ? "✅" : s === "skip" ? "➖" : "🚨")

export function slackMessage(result, { runUrl, recovered = false }) {
  const failed = result.checks.filter((c) => c.status === "fail")
  const head =
    result.status === "fail"
      ? `🚨 *Säkerhetskontrollen misslyckades* – ${failed.length} av ${result.checks.length} kontroller`
      : recovered
        ? "✅ *Säkerhetskontrollen är grön igen*"
        : "🛡️ *Veckans säkerhetskontroll: allt grönt*"
  const lines = (result.status === "fail" ? failed : result.checks).map((c) => `${icon(c.status)} *${esc(c.name)}*${c.detail ? ` – ${esc(c.detail)}` : ""}`)
  return {
    text: head.replace(/\*/g, ""),
    blocks: [
      { type: "section", text: { type: "mrkdwn", text: head } },
      { type: "section", text: { type: "mrkdwn", text: lines.join("\n").slice(0, 2900) || "–" } },
      ...(runUrl ? [{ type: "actions", elements: [{ type: "button", text: { type: "plain_text", text: "Öppna körningen" }, url: runUrl, ...(result.status === "fail" ? { style: "danger" } : {}) }] }] : []),
    ],
  }
}

export function issueBody(result, runUrl) {
  const rows = result.checks.map((c) => `| ${icon(c.status)} | ${c.name} | ${(c.detail ?? "").replace(/\|/g, "\\|")} |`)
  return [`Dev Helpers säkerhetskontroll misslyckades ${result.at ?? ""}.`, "", "| | Kontroll | Detaljer |", "|---|---|---|", ...rows, "", runUrl ? `Körning: ${runUrl}` : ""].join("\n")
}

/** Ska Slack få ett meddelande? */
export function shouldPostSlack(status, { wasFailing, manual, weekday }) {
  return status === "fail" || wasFailing || manual || weekday === 1
}

function gh(...args) {
  return execFileSync("gh", args, { encoding: "utf8" }).trim()
}

async function main() {
  const [file = "security-results.json"] = process.argv.slice(2).filter((a) => !a.startsWith("--"))
  const dryRun = process.argv.includes("--dry-run")
  const result = JSON.parse(readFileSync(file, "utf8"))
  const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null
  const canGh = !dryRun && Boolean(process.env.GH_TOKEN && process.env.GITHUB_REPOSITORY)

  // GitHub-ärendet.
  let wasFailing = false
  if (canGh) {
    try {
      gh("label", "create", LABEL, "--color", "D73A4A", "--description", "Dev Helpers säkerhetskontroll", "--force")
    } catch {}
    const open = JSON.parse(gh("issue", "list", "--label", LABEL, "--state", "open", "--json", "number", "--limit", "1") || "[]")
    wasFailing = open.length > 0
    if (result.status === "fail") {
      if (open.length) gh("issue", "comment", String(open[0].number), "--body", issueBody(result, runUrl))
      else gh("issue", "create", "--title", "🚨 Säkerhetskontrollen misslyckades", "--label", LABEL, "--body", issueBody(result, runUrl))
    } else if (open.length) {
      gh("issue", "close", String(open[0].number), "--comment", `✅ Grönt igen${runUrl ? ` – ${runUrl}` : ""}.`)
    }
  }

  // Adminpanelen.
  const reportUrl = process.env.SECURITY_REPORT_URL?.trim()
  const secret = process.env.SECURITY_REPORT_SECRET?.trim()
  if (!dryRun && reportUrl && secret) {
    const res = await fetch(reportUrl, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({ status: result.status, checks: result.checks, commit: process.env.GITHUB_SHA, ...(runUrl ? { run_url: runUrl } : {}) }),
    })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) console.error("adminpanelen svarade", res.status, j)
    else if (j.previous === "fail") wasFailing = true
  }

  // Slack.
  const manual = process.env.GITHUB_EVENT_NAME === "workflow_dispatch"
  const weekday = new Date().getUTCDay()
  if (dryRun || shouldPostSlack(result.status, { wasFailing, manual, weekday })) {
    await postSlack(slackMessage(result, { runUrl, recovered: result.status === "pass" && wasFailing }), { dryRun })
  }
  // Arbetsflödet blir rött när kontrollerna misslyckas.
  if (result.status === "fail") process.exitCode = 1
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
