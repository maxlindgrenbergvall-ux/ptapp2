// Dev Helper (v83): patchnoteringar i Slack när main uppdateras.
//   node scripts/devhelper/patch-notes.mjs <före-sha> <efter-sha> [--dry-run]
// Har en ny "## Nytt i vNN"-rubrik lagts till i README.md postas hela avsnittet.
// Annars postas commit-rubrikerna. Körs av .github/workflows/devhelper-patch-notes.yml.
import { execFileSync } from "node:child_process"

import { markdownToMrkdwn, postSlack, sections, esc } from "./slack.mjs"

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 }).trim()
const ZERO = /^0+$/

export function newVersionHeadings(diff) {
  return diff
    .split("\n")
    .filter((l) => /^\+## Nytt i /.test(l))
    .map((l) => l.slice(1).trim())
}

/** Avsnittet under rubriken (till nästa "## "). */
export function sectionOf(readme, heading) {
  const lines = readme.split("\n")
  const start = lines.findIndex((l) => l.trim() === heading)
  if (start < 0) return null
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l))
  if (end < 0) end = lines.length
  return lines.slice(start + 1, end).join("\n").trim()
}

export function buildMessage({ heading, body, commits, repoUrl, after }) {
  const commitLines = commits.slice(0, 15).map((c) => `• <${repoUrl}/commit/${c.sha}|\`${c.sha.slice(0, 7)}\`> ${esc(c.subject)}`)
  const more = commits.length > 15 ? `\n…och ${commits.length - 15} till` : ""
  if (heading && body) {
    const title = heading.replace(/^## /, "").replace(/^Nytt i /, "")
    const { blocks, truncated } = sections(markdownToMrkdwn(body, { linkBase: `${repoUrl}/blob/${after}` }))
    return {
      text: `🚀 Ny version: ${title}`,
      blocks: [
        { type: "header", text: { type: "plain_text", text: `🚀 ${title}`.slice(0, 150), emoji: true } },
        ...blocks,
        ...(truncated ? [{ type: "section", text: { type: "mrkdwn", text: `_…förkortat – <${repoUrl}/blob/${after}/README.md|läs hela i README>_` } }] : []),
        { type: "context", elements: [{ type: "mrkdwn", text: `${commits.length} ${commits.length === 1 ? "commit" : "commits"} · <${repoUrl}/commit/${after}|${after.slice(0, 7)}>` }] },
      ],
    }
  }
  return {
    text: `🛠️ ${commits.length} ${commits.length === 1 ? "ny ändring" : "nya ändringar"} på main`,
    blocks: [
      { type: "section", text: { type: "mrkdwn", text: `🛠️ *${commits.length} ${commits.length === 1 ? "ny ändring" : "nya ändringar"} på main*` } },
      { type: "section", text: { type: "mrkdwn", text: (commitLines.join("\n") + more).slice(0, 2900) } },
    ],
  }
}

async function main() {
  const [beforeArg, after = "HEAD"] = process.argv.slice(2).filter((a) => !a.startsWith("--"))
  const dryRun = process.argv.includes("--dry-run")
  // Ny gren eller force-push (före-commiten finns inte längre): bara senaste commiten.
  const known = (sha) => {
    try {
      execFileSync("git", ["cat-file", "-e", `${sha}^{commit}`], { stdio: "ignore" })
      return true
    } catch {
      return false
    }
  }
  const before = !beforeArg || ZERO.test(beforeArg) || !known(beforeArg) ? git("rev-parse", `${after}~1`) : beforeArg
  const range = `${before}..${after}`
  const commits = git("log", "--no-merges", "--format=%H%x09%s", range)
    .split("\n")
    .filter(Boolean)
    .map((l) => {
      const [sha, ...rest] = l.split("\t")
      return { sha, subject: rest.join("\t") }
    })
  if (!commits.length) {
    console.log("Inga nya commits – inget att annonsera.")
    return
  }
  const headings = newVersionHeadings(git("diff", range, "--", "README.md"))
  const heading = headings[0] ?? null
  const body = heading ? sectionOf(git("show", `${after}:README.md`), heading) : null
  const repoUrl = `${process.env.GITHUB_SERVER_URL ?? "https://github.com"}/${process.env.GITHUB_REPOSITORY ?? "maxlindgrenbergvall-ux/ptapp2"}`
  const sha = git("rev-parse", after)
  await postSlack(buildMessage({ heading, body, commits, repoUrl, after: sha }), { dryRun })
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
