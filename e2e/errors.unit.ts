// Enhetstester för v96: felrapporternas tvätt (inga personuppgifter), sidmallar,
// brusfilter, gruppering och att servern tvättar om det klienten skickar.
//   node scripts/unit.mjs errors
import { browserFamily, isNoise, scrubMessage, scrubPath } from "@/lib/errors/scrub"
import { errorBody, groupErrors, toRow, type ErrorRow } from "@/lib/errors/store"

let failed = 0
const check = (ok: boolean, name: string, detail?: unknown) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === undefined ? "" : ` → ${JSON.stringify(detail)}`}`)
  if (!ok) failed++
}

// ------------------------------------------------------------- meddelanden ---
const m1 = scrubMessage("TypeError: kunde inte spara anna.svensson+pt@gmail.com för klient 3f2b8c1e-1234-4abc-9def-0123456789ab")
check(!/anna|gmail|3f2b8c1e/.test(m1) && /\[e-post\]/.test(m1) && /\[id\]/.test(m1), "e-post och UUID tas bort", m1)
const m2 = scrubMessage("Ring 070-123 45 67 eller +46701234567, personnr 19900101-1234, kort 4111 1111 1111 1111")
check(!/\d{3}/.test(m2), "telefon, personnummer och kortnummer tas bort", m2)
// Påhittad nyckel som byggs vid körning – så att ingen nyckelliknande sträng står i källkoden (GitHubs hemlighetsskanning).
const fakeKey = ["sk", "live", "PAHITTAD0000000000000000"].join("_")
const m3 = scrubMessage(`Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.abcDEF123_- misslyckades, nyckel ${fakeKey}`)
check(!/eyJ|PAHITTAD/.test(m3) && (m3.match(/\[token\]/g) ?? []).length === 2, "JWT och nycklar tas bort", m3)
const m4 = scrubMessage("fetch https://ptapp2.vercel.app/api/x?token=hemligt&email=a@b.se#frag misslyckades")
check(!/hemligt|token=|a@b/.test(m4) && m4.includes("https://ptapp2.vercel.app/api/x"), "frågesträngar i adresser tas bort", m4)
check(scrubMessage("Cannot read properties of undefined (reading 'id')") === "Cannot read properties of undefined (reading 'id')", "vanliga felmeddelanden behålls som de är")
check(scrubMessage("x".repeat(5000)).length === 300 && scrubMessage("") === "Okänt fel" && scrubMessage(null) === "Okänt fel", "längd och tomma meddelanden")
check(scrubMessage("Steg 3 av 4") === "Steg 3 av 4" && scrubMessage("år 2026") === "år 2026", "korta tal (steg, årtal) behålls")

// ---------------------------------------------------------------- sökvägar ---
check(scrubPath("/klient/pass/3f2b8c1e-1234-4abc-9def-0123456789ab?x=1#y") === "/klient/pass/:id", "UUID i sökvägen blir :id, query och fragment bort", scrubPath("/klient/pass/3f2b8c1e-1234-4abc-9def-0123456789ab?x=1#y"))
check(scrubPath("/pt/klienter/12345/kost") === "/pt/klienter/:id/kost", "nummer blir :id")
check(scrubPath("/ref/anna%40gmail.com") === "/ref/:id", "e-post i sökvägen blir :id", scrubPath("/ref/anna%40gmail.com"))
check(scrubPath("/auth/callback/abcdefghijklmnopqrstuvwxyz123") === "/auth/callback/:id", "långa token-delar blir :id")
check(scrubPath("https://evil.example/klient?x") === "/klient" && scrubPath("") === "/", "hela adresser och tomt")
check(!/[?#@]/.test(scrubPath("/a/b@c?d#e")), "aldrig ? # @ (databasens check)")

// ------------------------------------------------------------------ övrigt ---
check(isNoise("ResizeObserver loop completed with undelivered notifications.") && isNoise("Script error.") && isNoise("x", "chrome-extension://abc/x.js"), "brus filtreras")
check(!isNoise("TypeError: x is undefined", "https://ptapp2.vercel.app/_next/static/chunks/a.js"), "riktiga fel filtreras inte")
check(browserFamily("Mozilla/5.0 (iPhone) AppleWebKit Version/18 Mobile Safari/604.1") === "Safari (mobil)" && browserFamily("Mozilla/5.0 (iPhone) CoaviraApp") === "App (iOS)" && browserFamily("Mozilla/5.0 Chrome/140 Safari/537") === "Chrome", "webbläsarfamilj")

void (async () => {
  // Servern tvättar alltid om – även om klienten skickar personuppgifter.
  const body = errorBody.parse({ kind: "error", message: "Fel för kalle@exempel.se 0701234567", path: "/klient/x/123?mail=kalle@exempel.se", platform: "ios" })
  const row = await toRow(body, "Mozilla/5.0 (iPhone) CoaviraApp")
  check(!/kalle|0701/.test(JSON.stringify(row)) && row.path === "/klient/x/:id" && row.browser === "App (iOS)", "servern tvättar om meddelande och sökväg", row)
  check(/^[0-9a-f]{32}$/.test(row.fingerprint), "fingeravtryck: 32 hex-tecken")
  const other = await toRow({ ...body, message: "Fel för lisa@exempel.se 0709999999", path: "/klient/x/456" }, "")
  check(other.fingerprint === row.fingerprint, "samma fel hos olika användare räknas ihop")
  const diff = await toRow({ ...body, path: "/pt" }, "")
  check(diff.fingerprint !== row.fingerprint, "samma meddelande på annan sida är ett annat fel")
  check(!errorBody.safeParse({ ...body, extra: 1 }).success && !errorBody.safeParse({ ...body, kind: "x" }).success, "okända fält och typer avvisas")
  check((await toRow({ ...body, digest: "abc<script>" }, "")).digest === null, "ogiltig felkod sparas inte")

  const at = (min: number) => new Date(Date.UTC(2026, 11, 16, 12, min)).toISOString()
  const rows: ErrorRow[] = [
    { ...row, created_at: at(1) },
    { ...row, created_at: at(5), platform: "web", browser: "Chrome" },
    { ...row, created_at: at(3) },
    { ...diff, created_at: at(2) },
  ]
  const groups = groupErrors(rows)
  check(groups.length === 2 && groups[0].count === 3 && groups[0].firstAt === at(1) && groups[0].lastAt === at(5), "gruppering: flest först, första och senaste", groups)
  check(groups[0].platforms.sort().join() === "ios,web" && groups[0].browsers.includes("Chrome"), "gruppering: plattformar och webbläsare")

  console.log(failed ? `\n${failed} fel` : "\nalla feltester gick igenom")
  process.exit(failed ? 1 : 0)
})()
