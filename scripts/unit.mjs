#!/usr/bin/env node
// Kör alla enhetstester (e2e/*.unit.ts och *.unit.mjs) med tsx, ett i taget, och sammanfattar.
//   node scripts/unit.mjs            # alla
//   node scripts/unit.mjs crm hyrox  # bara filer vars namn innehåller crm eller hyrox
// Filer som (indirekt) importerar `server-only` körs om med villkoret "react-server",
// så att även servermoduler går att testa. Övriga körs utan (react-dom/server m.fl. kräver det).
// Ett test räknas som rött om det avslutas med fel eller skriver en rad som börjar med FAIL.
import { spawn } from "node:child_process"
import { readdirSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const filters = process.argv.slice(2)
const files = readdirSync(path.join(root, "e2e"))
  .filter((f) => /\.unit\.(ts|mjs)$/.test(f) && (!filters.length || filters.some((x) => f.includes(x))))
  .sort()

const SERVER_ONLY = /cannot be imported from a Client Component/
const run = async (file) => {
  const first = await runOnce(file, false)
  return !first.ok && SERVER_ONLY.test(first.out) ? runOnce(file, true) : first
}
const runOnce = (file, serverCondition) =>
  new Promise((resolve) => {
    const t0 = Date.now()
    const child = spawn("npx", ["tsx", "--tsconfig", "tsconfig.json", `e2e/${file}`], {
      cwd: root,
      env: { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""}${serverCondition ? " --conditions=react-server" : ""}`.trim() },
      stdio: ["ignore", "pipe", "pipe"],
    })
    let out = ""
    child.stdout.on("data", (d) => (out += d))
    child.stderr.on("data", (d) => (out += d))
    const timer = setTimeout(() => child.kill("SIGKILL"), 120_000)
    child.on("exit", (code) => {
      clearTimeout(timer)
      const fails = out.split("\n").filter((l) => /^\s*FAIL/.test(l))
      resolve({ file, ok: code === 0 && fails.length === 0, fails, out, secs: ((Date.now() - t0) / 1000).toFixed(1) })
    })
  })

const results = []
for (const f of files) {
  const r = await run(f)
  results.push(r)
  console.log(`${r.ok ? "✓" : "✗"} ${f.padEnd(32)} ${r.secs} s`)
  if (!r.ok) console.log((r.fails.length ? r.fails.join("\n") : r.out.split("\n").slice(-20).join("\n")).replace(/^/gm, "    "))
}
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} gröna${failed.length ? ` – röda: ${failed.map((r) => r.file).join(", ")}` : ""}`)
process.exit(failed.length ? 1 : 0)
