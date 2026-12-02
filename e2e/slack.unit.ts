// Enhetstester för Slackbottarna (v83): meddelanden, schema, Google Kalender, webhookar.
//   NODE_OPTIONS=--conditions=react-server npx tsx --tsconfig tsconfig.json e2e/slack.unit.ts
import { createVerify, generateKeyPairSync } from "node:crypto"

import { safeEqual } from "@/lib/slack/auth"
import { calendarIds, eventToMeeting, parseServiceAccount, serviceAccountJwt, subjectFor } from "@/lib/slack/google-calendar"
import { esc, renderOutbox, swedishTime, swedishWhen, testMessage, type Meeting } from "@/lib/slack/messages"
import { newCalendarMeetings, planMeetingPosts, stockholmParts } from "@/lib/slack/schedule"
import { webhookUrl } from "@/lib/slack/send"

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

const crmMeeting = renderOutbox("meeting_booked", { source: "crm", lead_id: "L2", name: "Cia", gym: "SATS", start: "2026-12-04T09:00:00Z", booked_by: "Max" }, CRM)!
check(crmMeeting.text.startsWith("📅 Nytt samtal bokat: Cia"), "CRM-samtal bokat", crmMeeting.text)
check(json(crmMeeting).includes("Bokat av Max"), "CRM-samtal: bokat av")
check(renderOutbox("meeting_booked", { source: "crm", name: "Cia", start: "2026-12-04T09:00:00Z", rescheduled: true }, CRM)!.text.includes("ombokat"), "CRM-samtal ombokat")
const gcal = renderOutbox("meeting_booked", { source: "gcal", id: "e1", title: "Demo med Gymkedjan", start: "2026-12-04T13:00:00Z", end: "2026-12-04T13:30:00Z", meetUrl: "https://meet.google.com/abc", attendees: 3 }, CRM)!
check(gcal.text.startsWith("📅 Nytt möte: Demo med Gymkedjan"), "kalendermöte bokat")
check(json(gcal).includes("Gå med i mötet") && json(gcal).includes("3 deltagare"), "kalendermöte: länk och deltagare")

const m1: Meeting = { source: "crm", id: "L3", leadId: "L3", title: "Dan", start: "2026-12-04T08:00:00Z" }
const m2: Meeting = { source: "gcal", id: "e2", title: "Investerare", start: "2026-12-04T12:00:00Z", end: "2026-12-04T13:00:00Z" }
const digest = renderOutbox("meetings_digest", { date: "2026-12-04T07:00:00Z", meetings: [m1, m2], tomorrow: 1 }, CRM)!
check(digest.text === "Dagens möten: 2 st", "dagens möten", digest.text)
check(json(digest).includes("09:00") && json(digest).includes("13:00–14:00") && json(digest).includes("I morgon: 1 möte"), "dagens möten: tider och i morgon")
check(renderOutbox("meetings_digest", { date: "2026-12-04T07:00:00Z", meetings: [] }, CRM)!.text.includes("inga"), "dagens möten: inga")
const rem = renderOutbox("meeting_reminder", { ...m2, now: "2026-12-04T11:50:00Z" }, CRM)!
check(rem.text === "⏰ Om 10 min: Investerare", "påminnelse", rem.text)
check(renderOutbox("pt_activated", { name: "Eva", from_crm: true, lead_id: "L9" }, CRM)!.text.includes("aktiverad"), "pt_activated")
check(renderOutbox("okänd", {}, CRM) === null, "okänd typ → null")

const tm = testMessage(new Date("2026-12-04T07:00:00Z"), [m2, m1], 2, [])
check(tm.text.startsWith("🧪") && JSON.stringify(tm).includes("2 kommande möten") && JSON.stringify(tm).includes("Nästa: *Dan*"), "testmeddelande", tm)
check(JSON.stringify(testMessage(new Date(), [], 1, ["kalender x: 404"])).includes("1 fel"), "testmeddelande visar fel")

// --- schema ---
const fri0745 = new Date("2026-12-04T06:45:00Z") // fre 07:45 svensk tid
check(json(stockholmParts(fri0745)) === json({ date: "2026-12-04", weekday: 5, hour: 7, minute: 45 }), "stockholmParts", stockholmParts(fri0745))
check(stockholmParts(new Date("2026-07-01T22:30:00Z")).date === "2026-07-02", "stockholmParts sommartid")
const meetings: Meeting[] = [
  m1,
  m2,
  { source: "gcal", id: "e3", title: "Nästa dag", start: "2026-12-05T09:00:00Z" },
  { source: "gcal", id: "e4", title: "Snart", start: "2026-12-04T06:55:00Z" },
]
const plan = planMeetingPosts(fri0745, meetings)
const dig = plan.find((p) => p.kind === "meetings_digest")
check(dig?.key === "digest:2026-12-04", "digest-nyckel", dig?.key)
check((dig?.payload.meetings as Meeting[]).length === 3 && dig?.payload.tomorrow === 1, "digest: dagens och morgondagens", dig?.payload)
check(json(plan.filter((p) => p.kind === "meeting_reminder").map((p) => p.key)) === json([`remind:gcal:e4:${Date.parse("2026-12-04T06:55:00Z")}`]), "påminnelse bara inom 15 min")
check(!planMeetingPosts(new Date("2026-12-04T06:00:00Z"), meetings).some((p) => p.kind === "meetings_digest"), "ingen digest före 07:30")
check(!planMeetingPosts(new Date("2026-12-04T11:30:00Z"), meetings).some((p) => p.kind === "meetings_digest"), "ingen digest efter lunch")
check(!planMeetingPosts(new Date("2026-12-05T08:00:00Z"), meetings).some((p) => p.kind === "meetings_digest"), "ingen digest på lördag")
check(!planMeetingPosts(fri0745, [{ ...m2, id: "ad", allDay: true, start: "2026-12-04T06:50:00Z" }]).some((p) => p.kind === "meeting_reminder"), "ingen påminnelse för heldag")
const fresh = newCalendarMeetings(fri0745, [
  { ...m2, created: "2026-12-04T06:00:00Z" },
  { ...m2, id: "old", created: "2026-11-01T00:00:00Z" },
  { ...m2, id: "past", start: "2026-12-04T06:00:00Z", created: "2026-12-04T05:00:00Z" },
  { ...m1, created: "2026-12-04T06:00:00Z" },
], new Date("2026-12-02T06:45:00Z"))
check(json(fresh.map((f) => f.key)) === json([`gcal:e2:${Date.parse(m2.start)}`]), "nya kalendermöten: bara nya, kommande och från Google", fresh.map((f) => f.key))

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
  "max@coavira.fit"
)!
check(ev.title === "Säljmöte" && ev.meetUrl === "https://meet.google.com/x" && ev.attendees === 2 && ev.organizer === "max", "eventToMeeting", ev)
check(eventToMeeting({ id: "c", status: "cancelled", start: { dateTime: "2026-12-04T10:00:00Z" } }, null) === null, "inställt möte hoppas över")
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
check(safeEqual("abc", "abc") && !safeEqual("abc", "abd") && !safeEqual("abc", "abcd"), "safeEqual")

console.log(failed ? `\n${failed} fel` : "\nAlla Slack-tester ok")
process.exit(failed ? 1 : 0)
