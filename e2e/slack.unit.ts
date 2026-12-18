// Enhetstester för Slackbottarna (v83, v85): meddelanden, rapporter, schema, knappar, Google Kalender, signaturer.
//   NODE_OPTIONS=--conditions=react-server npx tsx --tsconfig tsconfig.json e2e/slack.unit.ts
import { createVerify, generateKeyPairSync } from "node:crypto"

import { safeEqual } from "@/lib/slack/auth"
import { calendarIds, eventToMeeting, parseServiceAccount, serviceAccountJwt, subjectFor } from "@/lib/slack/google-calendar"
import { bookingDiagnosis, bookingMessage, bookingsToAnnounce, calendarBookingKey, crmBookingKey, mentionsName, mergeMeetings, sameMeeting } from "@/lib/slack/merge"
import { esc, renderOutbox, swedishTime, swedishWhen, testMessage, type Meeting } from "@/lib/slack/messages"
import { meetingPeople, ownerNames, possessive } from "@/lib/slack/people"
import {
  fridayReport,
  morningReport,
  parseButtonValue,
  patchNotes,
  releaseSummary,
  patchNotesPreview,
  personButtons,
  personMeetings,
  scopeRange,
  sundayReport,
  type DevlogEvent,
  type PipelineSummary,
} from "@/lib/slack/reports"
import { addDays, dueReports, isoWeek, mondayOf, reportConfig, reportRanges, stockholmMidnight, stockholmParts } from "@/lib/slack/schedule"
import { webhookProblem, webhookUrl } from "@/lib/slack/send"
import { isSlackResponseUrl, slackSignature, verifySlackRequest } from "@/lib/slack/verify"

let failed = 0
const check = (ok: boolean, name: string, detail?: unknown) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok || detail === undefined ? "" : ` → ${JSON.stringify(detail)}`}`)
  if (!ok) failed++
}
const json = (x: unknown) => JSON.stringify(x)
const CRM = "https://crm.example"

// --- meddelanden ---
check(esc("<a & b>") === "&lt;a &amp; b&gt;", "esc")
check(swedishTime("2026-12-04T09:00:00Z") === "10:00", "svensk tid (vintertid)", swedishTime("2026-12-04T09:00:00Z"))
check(/^fre 4 dec kl\. 10:00$/.test(swedishWhen("2026-12-04T09:00:00Z")), "svenskt datum", swedishWhen("2026-12-04T09:00:00Z"))

const signup = renderOutbox("pt_signup", { name: "Anna <b>", city: "Malmö", from_crm: true, lead_id: "L1", instagram: "anna.pt", gym: "Nordic Wellness" }, CRM)!
check(signup.text.includes("från CRM:et"), "pt_signup från CRM: text")
check(json(signup).includes(`${CRM}/admin/leads?lead=L1`), "pt_signup: knapp till leaden")
check(json(signup).includes("Anna &lt;b&gt;") && !json(signup).includes("Anna <b>"), "pt_signup: namnet escapas")
check(json(signup).includes("https://instagram.com/anna.pt"), "pt_signup: Instagram-länk")
const unknown = renderOutbox("pt_signup", { name: "Bo", from_crm: false }, CRM)!
check(unknown.text.startsWith("👋") && json(unknown).includes("Inte i CRM:et") && !json(unknown).includes("lead="), "pt_signup okänd PT")
check(renderOutbox("pt_signup", { name: "X", from_crm: true, lead_id: "L1" }, null)!.blocks.every((b) => b.type !== "actions"), "ingen knapp utan CRM-adress")

// v85: inga inlägg om enskilda möten.
const m1: Meeting = { source: "crm", id: "L3", leadId: "L3", title: "Dan", start: "2026-12-04T08:00:00Z", owners: ["simon@coavira.fit"] }
const m2: Meeting = { source: "gcal", id: "e2", title: "Investerare", start: "2026-12-04T12:00:00Z", end: "2026-12-04T13:00:00Z", owners: ["max@coavira.fit", "simon@coavira.fit"] }
check(renderOutbox("meeting_booked", { source: "crm", lead_id: "L2", name: "Cia", start: "2026-12-04T09:00:00Z" }, CRM) === null, "bokat samtal postas inte (v85)")
check(renderOutbox("meeting_booked", { source: "gcal", id: "e1", title: "Demo", start: "2026-12-04T13:00:00Z" }, CRM) === null, "nytt kalendermöte postas inte")
check(renderOutbox("meeting_reminder", { ...m2, now: "2026-12-04T11:50:00Z" }, CRM) === null, "påminnelser postas inte")
check(renderOutbox("meetings_digest", { date: "2026-12-04T07:00:00Z", meetings: [m1] }, CRM) === null, "gamla dagens möten postas inte")
const rendered = renderOutbox("rendered", { text: "a &amp; b", blocks: [{ type: "section" }] }, CRM)!
check(rendered.text === "a &amp; b" && rendered.blocks.length === 1, "färdig rapport skickas som den är (ingen dubbel-escape)")
check(renderOutbox("rendered", { text: 1 }, CRM) === null, "trasig rapport → null")
check(renderOutbox("pt_activated", { name: "Eva", from_crm: true, lead_id: "L9" }, CRM)!.text.includes("aktiverad"), "pt_activated")
check(renderOutbox("okänd", {}, CRM) === null, "okänd typ → null")

const tm = testMessage(new Date("2026-12-04T07:00:00Z"), [m2, m1], 2, [])
check(tm.text.startsWith("🧪") && JSON.stringify(tm).includes("2 kommande möten") && JSON.stringify(tm).includes("Nästa: *Dan*"), "testmeddelande", tm)
check(JSON.stringify(testMessage(new Date(), [], 1, ["kalender x: 404"])).includes("1 fel"), "testmeddelande visar fel")

// --- schema (svensk tid) ---
const fri0745 = new Date("2026-12-04T06:45:00Z") // fre 07:45 svensk tid
check(json(stockholmParts(fri0745)) === json({ date: "2026-12-04", weekday: 5, hour: 7, minute: 45, second: 0 }), "stockholmParts", stockholmParts(fri0745))
check(stockholmParts(new Date("2026-07-01T22:30:00Z")).date === "2026-07-02", "stockholmParts sommartid")
check(stockholmMidnight("2026-12-04").toISOString() === "2026-12-03T23:00:00.000Z", "midnatt vintertid", stockholmMidnight("2026-12-04"))
check(stockholmMidnight("2026-07-02").toISOString() === "2026-07-01T22:00:00.000Z", "midnatt sommartid")
check(stockholmMidnight("2026-03-29").toISOString() === "2026-03-28T23:00:00.000Z" && stockholmMidnight("2026-03-30").toISOString() === "2026-03-29T22:00:00.000Z", "midnatt runt omställningen")
check(addDays("2026-12-30", 3) === "2027-01-02" && addDays("2026-03-01", -1) === "2026-02-28", "addDays")
check(mondayOf("2026-12-06") === "2026-11-30" && mondayOf("2026-12-07") === "2026-12-07" && mondayOf("2026-12-04") === "2026-11-30", "mondayOf (söndag hör till veckan innan)")
check(isoWeek("2026-12-04") === 49 && isoWeek("2026-12-07") === 50 && isoWeek("2027-01-01") === 53, "ISO-vecka", [isoWeek("2026-12-04"), isoWeek("2027-01-01")])

const cfg = reportConfig({})
check(json(cfg) === json({ morningHour: 7, sundayHour: 18, fridayHour: 20, patchnotesWeekday: 5, patchnotesHour: 16 }), "standardtider", cfg)
check(reportConfig({ SUNDAY_REPORT_HOUR: "17", MORNING_REPORT_HOUR: "25", PATCHNOTES_WEEKDAY: "off" }).sundayHour === 17, "tiden går att ändra i env")
check(reportConfig({ MORNING_REPORT_HOUR: "25" }).morningHour === 7 && reportConfig({ PATCHNOTES_WEEKDAY: "off" }).patchnotesWeekday === null, "ogiltig tid → standard, off → inga schemalagda patch notes")
const kinds = (iso: string, c = cfg) => dueReports(new Date(iso), c).map((r) => r.key)
check(json(kinds("2026-12-04T05:55:00Z")) === json([]), "fre 06:55: inget")
check(json(kinds("2026-12-04T06:05:00Z")) === json(["report:morning:2026-12-04"]), "fre 07:05: morgonrapport", kinds("2026-12-04T06:05:00Z"))
check(json(kinds("2026-12-04T08:50:00Z")) === json(["report:morning:2026-12-04"]), "försenad körning 09:50 skickar ändå")
check(json(kinds("2026-12-04T09:05:00Z")) === json([]), "10:05: för sent för morgonrapporten")
check(json(kinds("2026-12-05T06:05:00Z")) === json([]), "lördag: ingen morgonrapport")
check(json(kinds("2026-12-04T15:10:00Z")) === json(["report:patchnotes:2026-12-04"]), "fre 16:10: Patch Notes")
check(json(kinds("2026-12-04T19:05:00Z")) === json(["report:friday:2026-12-04"]), "fre 20:05: veckoanalys")
check(json(kinds("2026-12-06T17:05:00Z")) === json(["report:sunday:2026-12-06"]), "sön 18:05: söndagsrapport")
check(json(kinds("2026-06-05T18:05:00Z")) === json(["report:friday:2026-06-05"]), "sommartid: fre 20:05 = 18:05 UTC")
check(json(kinds("2026-12-04T15:10:00Z", { ...cfg, patchnotesWeekday: null })) === json([]), "Patch Notes avstängda på schema")
const sunRanges = reportRanges("sunday", "2026-12-06", new Date("2026-12-06T17:05:00Z"))
check(sunRanges[0].from.toISOString() === "2026-11-29T23:00:00.000Z" && sunRanges[1].from.toISOString() === "2026-12-06T23:00:00.000Z" && sunRanges[1].to.toISOString() === "2026-12-13T23:00:00.000Z", "söndag: veckan som gått + kommande vecka", sunRanges)

// --- personer och knappar ---
const people = meetingPeople({ SLACK_MEETING_PEOPLE: "Simon=Simon@coavira.fit, Max=max@coavira.fit, Trasig=inte-en-epost" })
check(json(people) === json([{ key: "simon", name: "Simon", emails: ["simon@coavira.fit"] }, { key: "max", name: "Max", emails: ["max@coavira.fit"] }]), "SLACK_MEETING_PEOPLE", people)
check(json(meetingPeople({ GOOGLE_CALENDAR_IDS: "max@coavira.fit,team@group.calendar.google.com,simon.s@coavira.fit" }).map((p) => p.name)) === json(["Max", "Simon"]), "standard: personkalendrarna")
check(possessive("Simon") === "Simons" && possessive("Max") === "Max" && possessive("Agnes") === "Agnes", "Simons möten / Max möten")
check(json(ownerNames(["MAX@coavira.fit", "okänd@x.se"], people)) === json(["Max"]), "ägarnamn")
const buttons = personButtons(people, "day", "2026-12-04")! as { elements: { action_id: string; value: string; text: { text: string } }[] }
check(json(buttons.elements.map((e) => e.text.text)) === json(["Simons möten", "Max möten"]), "knapparnas text")
check(json(buttons.elements.map((e) => e.action_id)) === json(["meetings_person:simon", "meetings_person:max"]), "action_id per person")
check(!buttons.elements[0].value.includes("@"), "ingen e-post i knappens värde")
check(json(parseButtonValue(buttons.elements[1].value)) === json({ p: "max", s: "day", d: "2026-12-04" }), "parseButtonValue")
check(parseButtonValue('{"p":"max","s":"year","d":"2026-12-04"}') === null && parseButtonValue('{"p":"MAX!","s":"day","d":"2026-12-04"}') === null && parseButtonValue("x") === null && parseButtonValue('{"p":"max","s":"day","d":"2026-13-45"}') === null, "ogiltiga värden avvisas")
check(scopeRange({ s: "week", d: "2026-12-07" }).to.toISOString() === "2026-12-13T23:00:00.000Z", "veckans intervall")

// --- rapporterna ---
const allDayEv: Meeting = { source: "gcal", id: "ad", title: "Ledig", start: "2026-12-04T12:00:00Z", allDay: true, owners: ["max@coavira.fit"] }
const morning = morningReport({ date: "2026-12-04", meetings: [m2, m1, allDayEv, { source: "gcal", id: "x", title: "I morgon", start: "2026-12-05T09:00:00Z" }], people, crmBase: CRM })
const mj = json(morning)
check(morning.text === "☀️ Dagens möten: 2 möten", "morgonrapport: antal (heldag räknas inte)", morning.text)
check(mj.includes("fredag 4 december") && mj.includes("Simon 2 · Max 1") && mj.includes("09:00") && mj.includes("13:00–14:00"), "morgonrapport: dag, per person och tider", mj)
check(mj.includes("meetings_person:simon") && mj.includes("Knapparna visar listan bara för dig") && !mj.includes("I morgon"), "morgonrapport: knappar, bara dagens möten")
check(mj.includes("Max, Simon") || mj.includes("Simon, Max"), "morgonrapport: vem som har mötet")
const empty = morningReport({ date: "2026-12-04", meetings: [], people, crmBase: CRM })
check(empty.text.includes("inga bokade") && json(empty).includes("Inga bokade möten idag"), "morgonrapport: 0 möten")

const now = new Date("2026-12-06T17:05:00Z")
const pipeline: PipelineSummary = {
  new_leads: 4,
  moves: [
    { from: "new", to: "qualified", count: 3 },
    { from: "qualified", to: "emailed", count: 9 },
    { from: "emailed", to: "meeting", count: 2 },
    { from: "new", to: "not_relevant", count: 4 },
    { from: "replied", to: "not_relevant", count: 1 },
    { from: "meeting", to: "customer", count: 1 },
  ],
  won: 1,
  lost: 2,
  converted: 1,
  calls_booked: 3,
  calls_held: 2,
  no_shows: 1,
  dms_sent: 20,
  replies: 5,
  by_status: { new: 30, qualified: 4, emailed: 12, meeting: 3, customer: 2 },
}
const sunday = sundayReport({
  date: "2026-12-06",
  now,
  lastWeek: [m1, m2, { ...m1, id: "ns", noShow: true }],
  nextWeek: [
    { source: "gcal", id: "n1", title: "Mån", start: "2026-12-07T08:00:00Z", owners: ["max@coavira.fit"] },
    { source: "crm", id: "n2", title: "Ons", start: "2026-12-09T13:30:00Z", owners: ["simon@coavira.fit"] },
    { source: "crm", id: "n3", title: "Ons 2", start: "2026-12-09T09:00:00Z", owners: ["simon@coavira.fit"] },
  ],
  pipeline,
  people,
  crmBase: CRM,
})
const sj = json(sunday)
check(sunday.text === "🗓️ Veckoöversikt: 3 möten bokade kommande vecka", "söndagsrapport: text", sunday.text)
check(sj.includes("vecka 50") && sj.includes("v. 49") && sj.includes("2 möten genomförda (Simon 2 · Max 1)") && sj.includes("4 nya leads") && sj.includes("1 ny kund"), "söndagsrapport: veckan som gått", sj)
check(sj.includes("Mån 7 dec:* 1 möte – 09:00") && sj.includes("Ons 9 dec:* 2 möten – 10:00, 14:30") && sj.includes("(Simon 2 · Max 1)"), "söndagsrapport: kommande vecka per dag")
check(sj.includes('\\"s\\":\\"week\\",\\"d\\":\\"2026-12-07\\"'), "söndagsknapparna gäller kommande vecka")

const friday = fridayReport({ date: "2026-12-04", now: new Date("2026-12-04T19:05:00Z"), week: [m1, m2, allDayEv, { ...m1, id: "ns", noShow: true }, { source: "gcal", id: "u", title: "Utan ägare", start: "2026-12-03T09:00:00Z" }], pipeline, people })
const fj = json(friday)
check(friday.text.startsWith("📊 Veckoanalys v. 49: 3 genomförda möten, 4 nya leads"), "veckoanalys: text", friday.text)
check(fj.includes("*Simon:* 2") && fj.includes("*Max:* 1") && fj.includes("*Övriga:* 1") && fj.includes("1 CRM-samtal uteblev"), "veckoanalys: per person", fj)
check(fj.includes("Vunna (kund): *1*") && fj.includes("Förlorade (ej aktuell): *2*") && fj.includes("Förflyttningar mellan steg (4)") && fj.includes("Kontaktad → Samtal bokat: *2*") && fj.includes("Samtal bokat → Onboarding / kund: *1*"), "veckoanalys: pipelinen", fj)
check(!fj.includes("→ Kvalificerad") && !fj.includes("→ Kontaktad") && !fj.includes("Ny lead → Ej aktuell") && !fj.includes("DM"), "v97: kontaktsteget räknas inte", fj)
check(fj.includes("Just nu: Samtal bokat 3 · Onboarding / kund 2"), "v97: Just nu visar bara steg efter kontakt", fj)
check(json(fridayReport({ date: "2026-12-04", now, week: [], pipeline: null, people })).includes("kunde inte läsas"), "veckoanalys: utan pipeline")

const pv = { p: "simon", s: "day" as const, d: "2026-12-04" }
const simon = personMeetings({ person: people[0], value: pv, meetings: [m1, m2, allDayEv], people, crmBase: CRM, now: fri0745 })
check(simon.text === "Simons möten: 2 möten" && json(simon).includes("idag, fredag 4 december") && !json(simon).includes("Ledig"), "Simons möten idag", simon)
const maxDay = personMeetings({ person: people[1], value: { ...pv, p: "max" }, meetings: [m1], people, crmBase: CRM, now: fri0745 })
check(maxDay.text === "Max möten: inga" && json(maxDay).includes("Max har inga möten bokade den dagen"), "0 möten", maxDay)
const maxWeek = personMeetings({ person: people[1], value: { p: "max", s: "week", d: "2026-12-07" }, meetings: [{ ...m2, start: "2026-12-08T12:00:00Z", end: null }, { ...m2, id: "z", start: "2026-12-20T12:00:00Z" }], people, crmBase: CRM, now })
check(maxWeek.text === "Max möten: 1 möte" && json(maxWeek).includes("vecka 50") && json(maxWeek).includes("Tisdag 8 december"), "veckovy grupperad per dag", maxWeek)

// --- Patch Notes ---
const ev0 = (e: Partial<DevlogEvent>): DevlogEvent => ({ type: "changes", title: "x", at: "2026-12-01T10:00:00Z", ...e })
check(patchNotes([], fri0745) === null, "inga händelser → inget meddelande")
const notes = patchNotes(
  [
    ev0({ type: "release", title: "v85: Rapporter", body: "*För användarna*\n• *Bättre bottar:* kortare rapporter\n    ◦ detalj som inte ska synas\n• Snabbare start – mindre väntan", url: "https://github.com/o/r/blob/abc/README.md", items: [{ text: "v85: rapporter", url: "https://github.com/o/r/commit/1" }, { text: "fix: knappar <b>", url: "https://github.com/o/r/commit/2" }], at: "2026-12-02T10:00:00Z" }),
    ev0({ items: [{ text: "Snabbare listor", url: "https://github.com/o/r/commit/3" }, { text: "fix: knappar <b>", url: "https://github.com/o/r/commit/2" }] }),
    ev0({ type: "security", title: "grön", status: "pass", at: "2026-12-03T03:17:00Z" }),
    ev0({ type: "security", title: "röd", status: "fail", url: "https://github.com/o/r/actions/runs/9", checks: [{ name: "npm audit", status: "fail", detail: "1 high" }, { name: "RLS", status: "pass" }], at: "2026-12-04T03:17:00Z" }),
  ],
  fri0745
)!
const nj = json(notes)
check(notes.text === "📝 Patch Notes: 1 nyhet, 1 fix, 2 säkerhetskontroller", "Patch Notes: sammanfattning", notes.text)
check(nj.includes("4 händelser sedan tis 1 dec") && nj.includes("🚀 *Nytt sedan sist*\\n• Rapporter") && !nj.includes("Bättre bottar"), "v98: Patch Notes – en rad per version", nj)
check(nj.includes("<https://github.com/o/r/blob/abc/README.md|Läs allt i versionshistoriken>") && !nj.includes("Ny version") && !nj.includes("v85"), "v98: en länk i stället för en sektion per version", nj)
check(releaseSummary("v96: kvalitet – CI, \"Kom igång\"") === "Kvalitet – CI, \"Kom igång\"" && releaseSummary("Rapporter") === "Rapporter", "v98: releaseSummary")
check(nj.includes("🐛 *Fixar*") && nj.includes("fix: knappar &lt;b&gt;") && nj.split("fix: knappar").length === 2, "Patch Notes: fixar en gång, escapade")
check(!nj.includes("Snabbare listor") && !nj.includes("v85: rapporter>"), "v98: commits listas inte när det finns en versionstext")
check(nj.includes("2 körningar · 1 ✅ · 1 🚨") && nj.includes("🚨 *röd*") && nj.includes("*npm audit* – 1 high") && !nj.includes("*RLS*"), "Patch Notes: säkerhet", nj)
check(notes.blocks.length <= 50 && notes.blocks.every((b) => !b.text || json(b.text).length < 3100), "Patch Notes: inom Slacks gränser")
const many = patchNotes(Array.from({ length: 120 }, (_, i) => ev0({ items: [{ text: `ändring ${i}` }] })), fri0745)!
check(many.blocks.length <= 50 && json(many).includes("…och 112 till"), "Patch Notes: många händelser kortas")
const preview = patchNotesPreview(notes, 4)
check(json(preview).includes('"action_id":"patchnotes_send"') && json(preview).includes("bara du ser den"), "förhandsvisning med knapp")
check(json(patchNotesPreview(null, 0)).includes("Inga nya händelser"), "förhandsvisning: tomt")

// --- Google Kalender ---
const ev = eventToMeeting(
  {
    id: "x",
    summary: "Säljmöte",
    start: { dateTime: "2026-12-04T10:00:00+01:00" },
    end: { dateTime: "2026-12-04T11:00:00+01:00" },
    hangoutLink: "https://meet.google.com/x",
    organizer: { email: "max@coavira.fit" },
    attendees: [{ self: true, responseStatus: "accepted" }, { responseStatus: "needsAction" }, { resource: true }],
    created: "2026-12-01T00:00:00Z",
  },
  "max@coavira.fit",
  "max@coavira.fit"
)!
check(json(ev.owners) === json(["max@coavira.fit"]), "kalendermöte: ägare = kalendern")
check(ev.title === "Säljmöte" && ev.meetUrl === "https://meet.google.com/x" && ev.attendees === 2 && ev.organizer === "max", "eventToMeeting", ev)
check(eventToMeeting({ id: "c", status: "cancelled", start: { dateTime: "2026-12-04T10:00:00Z" } }, null) === null, "inställt möte hoppas över")
check(eventToMeeting({ id: "b1", summary: "Blockad tid", start: { dateTime: "2026-12-04T10:00:00Z" } }, null) === null, "v97: eget kalenderblock är inget möte")
check(eventToMeeting({ id: "b2", summary: "Gym", start: { dateTime: "2026-12-04T10:00:00Z" }, attendees: [{ self: true }, { email: "rum@resource.calendar.google.com", resource: true }] }, null) === null, "v97: block med bara rum är inget möte")
check(eventToMeeting({ id: "b3", eventType: "focusTime", start: { dateTime: "2026-12-04T10:00:00Z" }, attendees: [{ self: true }, { email: "a@b.se" }] }, null) === null, "v97: fokustid är inget möte")
check(eventToMeeting({ id: "b4", transparency: "transparent", start: { dateTime: "2026-12-04T10:00:00Z" }, attendees: [{ email: "a@b.se" }] }, null) === null, "v97: ledig-händelse är inget möte")
check(eventToMeeting({ id: "b5", summary: "Samtal", start: { dateTime: "2026-12-04T10:00:00Z" }, hangoutLink: "https://meet.google.com/y" }, null) !== null, "v97: med möteslänk räknas det som möte")
check(eventToMeeting({ id: "d", attendees: [{ self: true, responseStatus: "declined" }], start: { dateTime: "2026-12-04T10:00:00Z" } }, null) === null, "nekat möte hoppas över")
const allDay = eventToMeeting({ id: "a", start: { date: "2026-12-04" } }, null)!
check(allDay.allDay === true && allDay.start === "2026-12-04T12:00:00Z" && allDay.title === "(Utan titel)", "heldagsmöte")
check(json(calendarIds(" a@x.se, ,b@x.se ")) === json(["a@x.se", "b@x.se"]), "calendarIds")
check(parseServiceAccount("{}") === null && parseServiceAccount("inte json") === null && parseServiceAccount(undefined) === null, "parseServiceAccount: ogiltig")

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 })
const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString()
const sa = parseServiceAccount(JSON.stringify({ client_email: "bot@proj.iam.gserviceaccount.com", private_key: pem.replace(/\n/g, "\\n") }))!
check(sa?.private_key.includes("\n-----END"), "parseServiceAccount: \\n i nyckeln")
const jwt = serviceAccountJwt(sa, 1_800_000_000)
const [h, b, s] = jwt.split(".")
const claims = JSON.parse(Buffer.from(b, "base64url").toString())
check(claims.iss === "bot@proj.iam.gserviceaccount.com" && claims.scope.endsWith("calendar.readonly") && claims.exp - claims.iat === 3600, "JWT-claims", claims)
check(createVerify("RSA-SHA256").update(`${h}.${b}`).verify(publicKey, Buffer.from(s, "base64url")), "JWT-signaturen verifieras")

check(!("sub" in claims), "utan delegering: ingen sub")
const delegated = JSON.parse(Buffer.from(serviceAccountJwt(sa, 1_800_000_000, "max@coavira.fit").split(".")[1], "base64url").toString())
check(delegated.sub === "max@coavira.fit" && delegated.scope.endsWith("calendar.readonly"), "delegering: sub = personen", delegated)

// --- domänomfattande delegering ---
const ids = ["max@coavira.fit", "team123@group.calendar.google.com", "simon@coavira.fit"]
check(subjectFor("max@coavira.fit", ids, {}) === null, "utan GOOGLE_DELEGATION: tjänstkontot läser")
check(subjectFor("max@coavira.fit", ids, { GOOGLE_DELEGATION: "1" }) === "max@coavira.fit", "delegering: läser som personen")
check(subjectFor("team123@group.calendar.google.com", ids, { GOOGLE_DELEGATION: "1" }) === "max@coavira.fit", "gemensam kalender: första personen")
check(subjectFor("team123@group.calendar.google.com", ids, { GOOGLE_DELEGATION: "1", GOOGLE_DELEGATE_USER: "simon@coavira.fit" }) === "simon@coavira.fit", "gemensam kalender: GOOGLE_DELEGATE_USER")
check(subjectFor("rum@resource.calendar.google.com", ["rum@resource.calendar.google.com"], { GOOGLE_DELEGATION: "1" }) === null, "bara resurser: ingen att läsa som")

// --- webhookar och hemligheter ---
check(webhookUrl("meetings", { SLACK_MEETINGS_WEBHOOK_URL: "https://hooks.slack.com/services/T1/B2/abc" }) === "https://hooks.slack.com/services/T1/B2/abc", "webhook godtas")
check(webhookUrl("dev", { SLACK_DEV_WEBHOOK_URL: "https://evil.example/services/x" }) === null, "annan värd avvisas")
check(webhookUrl("dev", { SLACK_DEV_WEBHOOK_URL: "http://localhost:9/x" }) === null, "localhost avvisas som standard")
check(webhookUrl("dev", { SLACK_DEV_WEBHOOK_URL: "http://localhost:9/x", SLACK_WEBHOOK_ALLOW_LOCAL: "1" }) === "http://localhost:9/x", "localhost i test")
check(webhookUrl("meetings", {}) === null, "saknad webhook")
check(webhookProblem("dev", {}) === "missing" && webhookProblem("dev", { SLACK_DEV_WEBHOOK_URL: '"https://hooks.slack.com/services/T1/B2/abc"' }) === "invalid_format", "diagnos: saknas / fel format")
check(webhookProblem("dev", { SLACK_DEV_WEBHOOK_URL: " https://hooks.slack.com/services/T1/B2/abc\n" }) === null, "diagnos: mellanslag och radbrytning tvättas bort")
check(isSlackResponseUrl("https://hooks.slack.com/actions/T1/123/abc") && !isSlackResponseUrl("https://evil.example/actions/x") && !isSlackResponseUrl("http://localhost:1/x", {}), "response_url bara till Slack")

// --- Slack-signaturer ---
const SECRET = "8f742231b10e8888abcd99yyyzzz85a5"
const body = "token=x&command=%2Fpatchnotes&text="
const nowSec = 1_800_000_000
const hdr = (sig: string, ts = String(nowSec)) => new Headers({ "x-slack-request-timestamp": ts, "x-slack-signature": sig })
const env = { SLACK_DEV_SIGNING_SECRET: SECRET, SLACK_MEETINGS_SIGNING_SECRET: "en-annan-hemlighet-1234" }
check(verifySlackRequest(hdr(slackSignature(SECRET, String(nowSec), body)), body, ["meetings", "dev"], nowSec, env) === "dev", "giltig signatur → rätt app")
check(verifySlackRequest(hdr(slackSignature(SECRET, String(nowSec), body)), body + "x", ["meetings", "dev"], nowSec, env) === null, "ändrad kropp avvisas")
check(verifySlackRequest(hdr(slackSignature(SECRET, String(nowSec - 600), body), String(nowSec - 600)), body, ["dev"], nowSec, env) === null, "gammal tidsstämpel avvisas")
check(verifySlackRequest(hdr(slackSignature(SECRET, String(nowSec), body)), body, ["meetings"], nowSec, env) === null, "fel app avvisas")
check(verifySlackRequest(hdr(slackSignature(SECRET, String(nowSec), body)), body, ["dev"], nowSec, { SLACK_DEV_SIGNING_SECRET: "kort" }) === null, "för kort hemlighet = avstängt")
check(safeEqual("abc", "abc") && !safeEqual("abc", "abd") && !safeEqual("abc", "abcd"), "safeEqual")


// --- v86: samma möte en gång (CRM vinner) och notis när ett möte läggs in i kalendern ---
{
  const T = "2026-12-10T09:00:00Z"
  const crm: Meeting = { source: "crm", id: "l1", leadId: "l1", leadName: "Sanna Ström", title: "Samtal: Sanna Ström (SATS, Malmö)", start: T, end: "2026-12-10T09:30:00Z", owners: ["simon@coavira.fit"] }
  const calSame: Meeting = { source: "gcal", id: "g1", title: "Coavira <> Sanna", start: "2026-12-10T09:05:00Z", owners: ["max@coavira.fit"], meetUrl: "https://meet.google.com/a", htmlUrl: "https://calendar.google.com/e1" }
  const calOwner: Meeting = { source: "gcal", id: "g2", title: "Demo", start: T, owners: ["simon@coavira.fit"] }
  const calOther: Meeting = { source: "gcal", id: "g3", title: "Lunch", start: T, owners: ["max@coavira.fit"] }
  const calLate: Meeting = { source: "gcal", id: "g4", title: "Sanna igen", start: "2026-12-10T10:00:00Z", owners: ["simon@coavira.fit"] }
  check(mentionsName("Coavira <> Sanna", "Sanna Ström") && mentionsName("Möte med ström", "Sanna Ström") && !mentionsName("Sannolikt", "Sanna Ström") && !mentionsName("Möte", null), "leadens namn i kalendertiteln")
  check(sameMeeting(crm, calSame) && sameMeeting(crm, calOwner) && !sameMeeting(crm, calOther) && !sameMeeting(crm, calLate), "samma möte: tid ±15 min och ägare eller namn")
  check(!sameMeeting(crm, { ...calOwner, allDay: true }), "heldagar matchas aldrig")
  const merged = mergeMeetings([crm], [calSame, calOther, calLate])
  check(merged.length === 3 && merged[0].title === crm.title && merged[0].meetUrl === "https://meet.google.com/a" && merged[0].owners?.join() === "simon@coavira.fit,max@coavira.fit", "CRM-samtalet står kvar och får videolänk och ägare", merged)
  check(!merged.some((m) => m.id === "g1") && merged.some((m) => m.id === "g3"), "kalenderdubbletten försvinner, andra möten är kvar")
  check(mergeMeetings([crm], [calSame, calOwner]).length === 1, "två kalenderhändelser för samma samtal → ett möte")
  check(crm.owners?.length === 1, "mergeMeetings ändrar inte indata")

  const now = new Date("2026-12-08T10:00:00Z")
  const H = 3_600_000
  const ext: Meeting = { source: "gcal", id: "e1", uid: "u1", title: "Intro med Studio Puls", start: T, created: "2026-12-08T09:50:00Z", external: true, owners: ["max@coavira.fit"] }
  const internal: Meeting = { ...ext, id: "e2", title: "Planering", external: false }
  const old: Meeting = { ...ext, id: "e3", created: "2026-12-08T05:00:00Z" }
  const past: Meeting = { ...ext, id: "e4", start: "2026-12-08T09:00:00Z" }
  const leadOnly: Meeting = { ...calOwner, id: "e5", created: "2026-12-08T09:55:00Z", external: false }
  // v93: kunden bjöds in i efterhand – händelsen är gammal men ändrades nyss.
  const invitedLater: Meeting = { ...calOwner, id: "e7", uid: "u7", created: "2026-11-01T08:00:00Z", updated: "2026-12-08T09:58:00Z", external: true }
  const got = bookingsToAnnounce([ext, internal, old, past, leadOnly, { ...ext, id: "e6", created: null }, invitedLater], [crm], now, 3 * H)
  check(got.map((g) => g.meeting.id).join() === "e1,e7" && got[1].lead?.id === "l1" && got[0].lead === null, "v93: notis bara för kommande möten med extern gäst – även när kunden bjuds in i efterhand", got.map((g) => g.meeting.id))
  check(!got.some((g) => g.meeting.id === "e5"), "v93: ett internt möte ger ingen notis även om det matchar en lead")
  const msg = bookingMessage({ meeting: { ...leadOnly, meetUrl: "https://meet.google.com/x", htmlUrl: "https://calendar.google.com/e5" }, lead: crm, who: ["Simon"], crmBase: "https://crm.coavira.fit" })
  const mj = JSON.stringify(msg)
  check(msg.text.startsWith("📅 Möte inlagt i kalendern: Samtal: Sanna Ström") && mj.includes("Registrerat i CRM:et") && mj.includes("Bokat av Simon") && mj.includes("Öppna i CRM") && mj.includes("Öppna i kalendern") && mj.includes("Videolänk"), "notisen visar CRM-namnet och länkar", msg)
  const msg2 = JSON.stringify(bookingMessage({ meeting: ext, lead: null, who: [], crmBase: null }))
  check(msg2.includes("Intro med Studio Puls") && msg2.includes("Inte registrerat i CRM:et än") && !msg2.includes("Öppna i CRM"), "utan lead: påminnelse om Boka samtal", msg2)
  check(!mj.includes("@coavira.fit"), "notisen har inga e-postadresser")
  const rendered = renderOutbox("calendar_booked", msg, null)
  check(rendered?.text === msg.text && rendered.blocks.length === msg.blocks.length, "calendar_booked postas som den är")
  const ev = (attendees: { email?: string; self?: boolean; resource?: boolean }[]) => eventToMeeting({ id: "x", iCalUID: "uid-x", summary: "M", start: { dateTime: T }, attendees }, "max", "max@coavira.fit", ["coavira.fit"])
  check(ev([{ email: "max@coavira.fit", self: true }, { email: "kund@gym.se" }])?.external === true, "extern gäst → externt möte")
  check(ev([{ email: "max@coavira.fit", self: true }, { email: "simon@coavira.fit" }, { email: "rum@resource.calendar.google.com", resource: true }])?.external === false, "bara vi själva → internt")
  check(ev([{ email: "kund@gym.se" }])?.uid === "uid-x", "iCalUID följer med")
  const d = bookingDiagnosis([ext, internal, old, past, leadOnly], [crm], now, 3 * H)
  check(d.upcoming === 4 && d.recent === 3 && d.external === 1 && d.crm === 1, "diagnos: kommande, nyligen inlagda, externa, i CRM:et", d)
  check(JSON.stringify(bookingMessage({ meeting: ext, lead: null, who: [], crmBase: null, test: true })).includes("🧪 Testutskick"), "testutskicket är märkt")
  check(crmBookingKey(crm) === `crm_booked:${crm.leadId}:${Math.floor(Date.parse(crm.start) / 1000)}` && calendarBookingKey({ id: "e1", uid: "u@g" }) === "gcal_booked:u@g" && calendarBookingKey({ id: "e1" }) === "gcal_booked:e1", "nycklar för bokningsnotisen")
  check(eventToMeeting({ id: "y", summary: "M", start: { dateTime: T }, attendees: [{ email: "kund@gym.se" }], created: "2026-11-01T08:00:00Z", updated: "2026-12-08T09:58:00Z" }, "max")?.updated === "2026-12-08T09:58:00Z", "v93: ändringstiden följer med från kalendern")
}

console.log(failed ? `\n${failed} fel` : "\nAlla Slack-tester ok")
process.exit(failed ? 1 : 0)
