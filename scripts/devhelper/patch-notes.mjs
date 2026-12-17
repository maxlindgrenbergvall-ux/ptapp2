// Dev Helper (v83, v85): patchnoteringar när main uppdateras.
//   node scripts/devhelper/patch-notes.mjs <före-sha> <efter-sha> [--dry-run]
// v85: postas inte direkt i Slack. Händelsen sparas på servern (POST
// /api/crm/devlog) och kommer med i nästa samlade "Patch Notes" (schema eller
// /patchnotes i Slack). Har en ny "## Nytt i vNN"-rubrik lagts till i CHANGELOG.md
// (v96; före det README.md) sparas avsnittet som en ny version, annars
// commit-rubrikerna som ändringar.
// Körs av .github/workflows/devhelper-patch-notes.yml.
import { execFileSync } from "node:child_process"

import { markdownToMrkdwn, postDevlog } from "./slack.mjs"

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 20 * 1024 * 1024 }).trim()
const ZERO = /^0+$/

/** Filerna med versionshistoriken – CHANGELOG.md sedan v96, README.md före det. */
export const NOTES_FILES = ["CHANGELOG.md", "README.md"]

/**
 * Nya "## Nytt i …"-rubriker i en diff. En rubrik som både tas bort och läggs till
 * (flyttad mellan README.md och CHANGELOG.md) är inte ny.
 */
export function newVersionHeadings(diff) {
  const lines = diff.split("\n")
  const of = (sign) => lines.filter((l) => l.startsWith(`${sign}## Nytt i `)).map((l) => l.slice(1).trim())
  const removed = new Set(of("-"))
  return of("+").filter((h) => !removed.has(h))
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

/** Händelsen till Dev Helpers kö (se src/app/api/crm/devlog/route.ts). */
export function buildEvent({ heading, body, commits, repoUrl, after, file = "CHANGELOG.md" }) {
  const items = commits.slice(0, 60).map((c) => ({ text: c.subject.slice(0, 300) || c.sha.slice(0, 7), url: `${repoUrl}/commit/${c.sha}` }))
  if (heading && body) {
    const title = heading.replace(/^## /, "").replace(/^Nytt i /, "").slice(0, 150)
    return {
      type: "release",
      title,
      body: markdownToMrkdwn(body, { linkBase: `${repoUrl}/blob/${after}` }).slice(0, 8000),
      items,
      url: `${repoUrl}/blob/${after}/${file}`,
      commit: after,
    }
  }
  return {
    type: "changes",
    title: `${commits.length} ${commits.length === 1 ? "ny ändring" : "nya ändringar"} på main`,
    items,
    url: `${repoUrl}/commit/${after}`,
    commit: after,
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
  const headings = newVersionHeadings(git("diff", range, "--", ...NOTES_FILES))
  const heading = headings[0] ?? null
  const show = (f) => {
    try {
      return git("show", `${after}:${f}`)
    } catch {
      return "" // filen finns inte i den commiten
    }
  }
  const found = heading ? NOTES_FILES.map((f) => ({ f, body: sectionOf(show(f), heading) })).find((x) => x.body) : null
  const repoUrl = `${process.env.GITHUB_SERVER_URL ?? "https://github.com"}/${process.env.GITHUB_REPOSITORY ?? "maxlindgrenbergvall-ux/ptapp2"}`
  const sha = git("rev-parse", after)
  await postDevlog(buildEvent({ heading, body: found?.body ?? null, commits, repoUrl, after: sha, file: found?.f }), { dryRun })
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e)
    process.exit(1)
  })
}
