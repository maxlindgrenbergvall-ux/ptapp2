// Enhetstester för v95: din vanliga kalender i appen via hemlig iCal-adress.
//   NODE_OPTIONS=--conditions=react-server npx tsx --tsconfig tsconfig.json e2e/external-calendar.unit.ts
import { maskCalendarUrl, normalizeCalendarUrl } from "@/lib/calendar/external"
import { fetchCalendar, parseIcs } from "@/lib/calendar/external-ics"

let failed = 0
const check = (ok: boolean, name: string, detail?: unknown) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === undefined ? "" : ` → ${JSON.stringify(detail)}`}`)
  if (!ok) failed++
}

// --------------------------------------------------------------- adresser ---
const g = normalizeCalendarUrl("  https://calendar.google.com/calendar/ical/abc%40gmail.com/private-123/basic.ics ")
check(g.ok && g.provider === "google", "Google: hemlig iCal-adress godtas")
const i = normalizeCalendarUrl("webcal://p52-caldav.icloud.com/published/2/MTIz")
check(i.ok && i.provider === "icloud" && i.url.startsWith("https://p52-caldav.icloud.com/"), "iCloud: webcal:// blir https://", i)
check(normalizeCalendarUrl("https://outlook.office365.com/owa/calendar/x/y/reachcalendar.ics").ok, "Outlook godtas")
for (const bad of ["http://calendar.google.com/x.ics", "https://evil.example/x.ics", "https://calendar.google.com.evil.example/x.ics", "https://169.254.169.254/latest", "https://localhost/x", "https://user:pw@calendar.google.com/x", "https://calendar.google.com:8443/x", "file:///etc/passwd", "inte en adress"]) {
  check(!normalizeCalendarUrl(bad).ok, `avvisas: ${bad}`)
}
check(maskCalendarUrl("https://calendar.google.com/calendar/ical/hemlig/private-abcdef123456/basic.ics") === "calendar.google.com/…ic.ics", "adressen maskeras", maskCalendarUrl("https://calendar.google.com/calendar/ical/hemlig/private-abcdef123456/basic.ics"))

// ------------------------------------------------------------- tolkningen ---
const ics = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//Test//SV",
  "BEGIN:VTIMEZONE",
  "TZID:Europe/Stockholm",
  "BEGIN:STANDARD",
  "DTSTART:19701025T030000",
  "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
  "TZOFFSETFROM:+0200",
  "TZOFFSETTO:+0100",
  "END:STANDARD",
  "BEGIN:DAYLIGHT",
  "DTSTART:19700329T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
  "TZOFFSETFROM:+0100",
  "TZOFFSETTO:+0200",
  "END:DAYLIGHT",
  "END:VTIMEZONE",
  // Enstaka möte 09:00–10:00 svensk tid (vinter: UTC+1).
  "BEGIN:VEVENT",
  "UID:a1",
  "SUMMARY:Tandläkare",
  "DTSTART;TZID=Europe/Stockholm:20261216T090000",
  "DTEND;TZID=Europe/Stockholm:20261216T100000",
  "END:VEVENT",
  // Veckomöte varje måndag 08:30 – en förekomst flyttad, en struken.
  "BEGIN:VEVENT",
  "UID:r1",
  "SUMMARY:Veckomöte",
  "DTSTART;TZID=Europe/Stockholm:20261130T083000",
  "DTEND;TZID=Europe/Stockholm:20261130T090000",
  "RRULE:FREQ=WEEKLY;BYDAY=MO",
  "EXDATE;TZID=Europe/Stockholm:20261214T083000",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "UID:r1",
  "RECURRENCE-ID;TZID=Europe/Stockholm:20261221T083000",
  "SUMMARY:Veckomöte (flyttat)",
  "DTSTART;TZID=Europe/Stockholm:20261222T130000",
  "DTEND;TZID=Europe/Stockholm:20261222T133000",
  "END:VEVENT",
  // Heldag.
  "BEGIN:VEVENT",
  "UID:d1",
  "SUMMARY:Ledig",
  "DTSTART;VALUE=DATE:20261218",
  "DTEND;VALUE=DATE:20261219",
  "END:VEVENT",
  // Inställt.
  "BEGIN:VEVENT",
  "UID:c1",
  "SUMMARY:Inställt",
  "STATUS:CANCELLED",
  "DTSTART:20261217T120000Z",
  "DTEND:20261217T130000Z",
  "END:VEVENT",
  // Utanför intervallet.
  "BEGIN:VEVENT",
  "UID:o1",
  "SUMMARY:Gammalt",
  "DTSTART:20250101T120000Z",
  "DTEND:20250101T130000Z",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n")

const evs = parseIcs(ics, new Date("2026-12-14T00:00:00Z"), new Date("2026-12-28T00:00:00Z"))
const by = (t: string) => evs.filter((e) => e.title === t)
check(by("Tandläkare").length === 1 && by("Tandläkare")[0].start === "2026-12-16T08:00:00.000Z" && by("Tandläkare")[0].end === "2026-12-16T09:00:00.000Z", "tidszon: 09:00 svensk tid = 08:00 UTC", by("Tandläkare"))
check(by("Veckomöte").length === 0 && by("Veckomöte (flyttat)").length === 1 && by("Veckomöte (flyttat)")[0].start === "2026-12-22T12:00:00.000Z", "återkommande: struken förekomst borta, flyttad på nya tiden", evs.map((e) => `${e.title} ${e.start}`))
check(by("Ledig").length === 1 && by("Ledig")[0].allDay, "heldag markeras")
check(by("Inställt").length === 0 && by("Gammalt").length === 0, "inställda och gamla händelser hoppas över")
check(parseIcs(ics, new Date("2026-12-28T00:00:00Z"), new Date("2027-01-05T00:00:00Z")).filter((e) => e.title === "Veckomöte").length === 2, "serien fortsätter framåt (28/12 och 4/1)")
const endless = ["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:x", "SUMMARY:Varje minut", "DTSTART:20200101T000000Z", "DTEND:20200101T000100Z", "RRULE:FREQ=MINUTELY", "END:VEVENT", "END:VCALENDAR"].join("\r\n")
const t0 = Date.now()
const many = parseIcs(endless, new Date("2026-12-14T00:00:00Z"), new Date("2026-12-28T00:00:00Z"))
check(many.length <= 500 && Date.now() - t0 < 3000, "oändlig serie: begränsad och snabb", { n: many.length, ms: Date.now() - t0 })

void (async () => {
// ---------------------------------------------------------------- hämtning ---
const fake = (responses: Record<string, () => Response>) => (async (url: string) => {
  const r = responses[url]
  if (!r) throw new Error(`oväntad hämtning ${url}`)
  return r()
}) as unknown as typeof fetch
const ok = await fetchCalendar("https://calendar.google.com/a.ics", fake({ "https://calendar.google.com/a.ics": () => new Response("BEGIN:VCALENDAR\r\nEND:VCALENDAR") }))
check(ok.startsWith("BEGIN:VCALENDAR"), "hämtar en iCal-fil")
const hop = await fetchCalendar("https://p52-caldav.icloud.com/x", fake({
  "https://p52-caldav.icloud.com/x": () => new Response(null, { status: 301, headers: { location: "https://p60-caldav.icloud.com/x" } }),
  "https://p60-caldav.icloud.com/x": () => new Response("BEGIN:VCALENDAR\r\nEND:VCALENDAR"),
}))
check(hop.startsWith("BEGIN"), "iCloud: omdirigering inom iCloud följs")
const err = async (p: Promise<unknown>) => p.then(() => "inget fel", (e: Error) => e.message)
for (const loc of ["http://169.254.169.254/latest/meta-data", "https://169.254.169.254/latest/meta-data", "https://evil.example/x.ics"]) check(/https|stöds/.test(await err(fetchCalendar("https://calendar.google.com/a.ics", fake({ "https://calendar.google.com/a.ics": () => new Response(null, { status: 302, headers: { location: loc } }) })))), `omdirigering stoppas: ${loc}`)
check(/inte en iCal/.test(await err(fetchCalendar("https://calendar.google.com/a.ics", fake({ "https://calendar.google.com/a.ics": () => new Response("<html>login</html>") })))), "en webbsida godtas inte som kalender")
check(/hittades inte/.test(await err(fetchCalendar("https://calendar.google.com/a.ics", fake({ "https://calendar.google.com/a.ics": () => new Response("", { status: 404 }) })))), "fel länk: begripligt fel")
check(/för stor/.test(await err(fetchCalendar("https://calendar.google.com/a.ics", fake({ "https://calendar.google.com/a.ics": () => new Response("BEGIN:VCALENDAR" + "x".repeat(3_100_000)) })))), "för stor fil stoppas")


  console.log(failed ? `\n${failed} FEL` : "\nalla kalendertester gick igenom")
  process.exit(failed ? 1 : 0)
})()
