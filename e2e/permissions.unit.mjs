// Enhetstest för v96: tillåt-texterna har en källa (mobile/permissions.json) och apparna stämmer med den.
//   node e2e/permissions.unit.mjs
import { readFileSync } from "node:fs"

import { iosTexts, loadPermissions, manifestPermissions, plistTexts, problems, writePlist } from "../scripts/permissions.mjs"

let failed = 0
const check = (cond, msg, detail) => {
  console.log(cond ? "ok  " : "FAIL", msg, cond || detail === undefined ? "" : JSON.stringify(detail))
  if (!cond) failed++
}

const perms = loadPermissions()
const plist = readFileSync("ios/App/App/Info.plist", "utf8")
const manifest = readFileSync("android/app/src/main/AndroidManifest.xml", "utf8")
const list = problems(perms, plist, manifest)
check(list.length === 0, "iOS och Android stämmer med mobile/permissions.json", list)

// Samma ton: varje text nämner Coavira, är en hel mening och lagom lång för systemrutan.
for (const p of perms.filter((x) => x.ios.length)) {
  check(/^Coavira /.test(p.text) && /\.$/.test(p.text) && p.text.length <= 220, `${p.name}: "Coavira …", hel mening, högst 220 tecken`, p.text.length)
}

// Skrivfunktionen: ersätter befintliga, lägger till saknade, escapar XML.
const tiny = "<plist>\n<dict>\n\t<key>NSCameraUsageDescription</key>\n\t<string>gammal</string>\n</dict>\n</plist>"
const out = writePlist(tiny, { NSCameraUsageDescription: "ny & bättre", NSMicrophoneUsageDescription: "<mik>" })
check(plistTexts(out).NSCameraUsageDescription === "ny & bättre" && out.includes("ny &amp; bättre"), "befintlig text ersätts (escapad)")
check(plistTexts(out).NSMicrophoneUsageDescription === "<mik>" && out.trim().endsWith("</dict>\n</plist>"), "saknad nyckel läggs till i dict")
check(Object.keys(iosTexts(perms)).includes("NSCalendarsFullAccessUsageDescription"), "kalendern har iOS 17-nyckeln")

// Bortplockade Health Connect-behörigheter räknas inte som efterfrågade.
check(!manifestPermissions(manifest).some((a) => a.startsWith("android.permission.health.WRITE")), "Android ber aldrig om att skriva hälsodata")
check(problems(perms, plist, manifest + '\n<uses-permission android:name="android.permission.READ_CONTACTS" />').some((x) => x.includes("READ_CONTACTS")), "en ny Android-behörighet utan text i källan upptäcks")

if (failed) process.exit(1)
