#!/usr/bin/env node
// Tillåt-texterna (v96): en källa – mobile/permissions.json – för iOS och Android.
//   node scripts/permissions.mjs           # kontrollera att apparna stämmer med källan
//   node scripts/permissions.mjs --write   # skriv texterna till ios/App/App/Info.plist
// Android har inga egna texter (systemet frågar), men behörigheterna i
// AndroidManifest.xml ska vara exakt de som står i källan (+ INTERNET).
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const SOURCE = path.join(root, "mobile", "permissions.json")
const PLIST = path.join(root, "ios", "App", "App", "Info.plist")
const MANIFEST = path.join(root, "android", "app", "src", "main", "AndroidManifest.xml")
/** Behörigheter utan fråga till användaren – behöver inte stå i källan. */
const ANDROID_IMPLICIT = new Set(["android.permission.INTERNET"])

const escapeXml = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
const unescapeXml = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")

export function loadPermissions(file = SOURCE) {
  return JSON.parse(readFileSync(file, "utf8")).permissions
}

/** iOS-nyckel → text enligt källan. */
export function iosTexts(perms) {
  return Object.fromEntries(perms.flatMap((p) => p.ios.map((k) => [k, p.text])))
}

/** Texterna som står i Info.plist (alla *UsageDescription). */
export function plistTexts(plist) {
  const out = {}
  for (const m of plist.matchAll(/<key>(NS\w+UsageDescription)<\/key>\s*<string>([\s\S]*?)<\/string>/g)) out[m[1]] = unescapeXml(m[2])
  return out
}

/** Info.plist med källans texter (befintliga nycklar ersätts, saknade läggs till sist i dict). */
export function writePlist(plist, texts) {
  let out = plist
  for (const [key, text] of Object.entries(texts)) {
    const re = new RegExp(`(<key>${key}</key>\\s*<string>)[\\s\\S]*?(</string>)`)
    if (re.test(out)) out = out.replace(re, `$1${escapeXml(text)}$2`)
    else out = out.replace(/(\n)(<\/dict>\s*<\/plist>)/, `\n\t<key>${key}</key>\n\t<string>${escapeXml(text)}</string>$1$2`)
  }
  return out
}

/** Android-behörigheter som appen ber om (de som tas bort med tools:node="remove" räknas inte). */
export function manifestPermissions(manifest) {
  return [...manifest.matchAll(/<uses-permission\s+android:name="([^"]+)"([^>]*)\/>/g)].filter((m) => !/tools:node="remove"/.test(m[2])).map((m) => m[1])
}

/** Avvikelser mellan källan och apparna – tom lista = i synk. */
export function problems(perms, plist, manifest) {
  const out = []
  const want = iosTexts(perms)
  const have = plistTexts(plist)
  for (const [k, t] of Object.entries(want)) {
    if (!(k in have)) out.push(`Info.plist saknar ${k}`)
    else if (have[k] !== t) out.push(`Info.plist: ${k} skiljer sig från mobile/permissions.json`)
  }
  for (const k of Object.keys(have)) if (!(k in want)) out.push(`Info.plist har ${k} som inte står i mobile/permissions.json`)
  const android = new Set(perms.flatMap((p) => p.android))
  const asked = manifestPermissions(manifest)
  for (const a of android) if (!asked.includes(a)) out.push(`AndroidManifest.xml saknar ${a}`)
  for (const a of asked) if (!android.has(a) && !ANDROID_IMPLICIT.has(a)) out.push(`AndroidManifest.xml ber om ${a} som inte står i mobile/permissions.json`)
  return out
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const perms = loadPermissions()
  if (process.argv.includes("--write")) {
    writeFileSync(PLIST, writePlist(readFileSync(PLIST, "utf8"), iosTexts(perms)))
    console.log("Info.plist uppdaterad från mobile/permissions.json")
  }
  const list = problems(perms, readFileSync(PLIST, "utf8"), readFileSync(MANIFEST, "utf8"))
  for (const p of list) console.log("FAIL", p)
  if (list.length) {
    console.log("Rätta i mobile/permissions.json och kör `node scripts/permissions.mjs --write` (Android-behörigheter: AndroidManifest.xml).")
    process.exit(1)
  }
  console.log("ok   tillåt-texterna stämmer i iOS och Android")
}
