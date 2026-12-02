// Låtsas-Supabase för e2e-test: auth (lösenord, user, refresh, logout) och REST
// med fasta fixtures per användare. Alla skrivningar loggas och kan hämtas via /__log.
import http from "node:http"

const today = new Date()
const iso = (d) => d.toISOString().slice(0, 10)
const TODAY = iso(today)
const T1 = "11111111-0000-4000-8000-000000000001"
const C1 = "22222222-0000-4000-8000-000000000001"
const W1 = "33333333-0000-4000-8000-000000000001"
const N1 = "77777777-0000-4000-8000-000000000001"
// v22: ny PT som inte gjort klart onboardingen (profil + Stripe Connect).
const T2 = "11111111-0000-4000-8000-000000000002"
// v31: befintliga konton som tvingas genom det nya intro-flödet (onboarding_completed = false i JWT:n).
const C_INTRO = "22222222-0000-4000-8000-00000000a001"
const T_INTRO = "11111111-0000-4000-8000-00000000a002"

const users = {
  "sara@test.se": { id: C1, email: "sara@test.se", password: "hemligt123", user_metadata: { role: "client", full_name: "Sara Test" }, app_metadata: { role: "client" } },
  "elin@test.se": { id: T1, email: "elin@test.se", password: "hemligt123", user_metadata: { role: "trainer", full_name: "Elin Test" }, app_metadata: { role: "trainer", pt_ready: true } },
  // v22: PT vars token saknar pt_ready (databasen före v22) – ska släppas in som förut.
  "gammalpt@test.se": { id: "11111111-0000-4000-8000-000000000003", email: "gammalpt@test.se", password: "hemligt123", user_metadata: { role: "trainer", full_name: "Greta Gammal" }, app_metadata: { role: "trainer" } },
  "nypt@test.se": { id: T2, email: "nypt@test.se", password: "hemligt123", user_metadata: { role: "trainer", full_name: "Nils Ny" }, app_metadata: { role: "trainer", pt_ready: false, onboarding_completed: false } },
  // v6: nytt konto (t.ex. via Google) som inte valt kontotyp än.
  "ny@test.se": { id: N1, email: "ny@test.se", password: "hemligt123", user_metadata: { name: "Nova Ny" }, app_metadata: {} },
  // v8: PT-konto vars session (simulerat) kommer från Google – ska loggas ut.
  "pt-google@test.se": { id: "11111111-0000-4000-8000-000000000009", email: "pt-google@test.se", password: "hemligt123", user_metadata: { role: "trainer", full_name: "PT Google" }, app_metadata: { role: "trainer" }, amr: [{ method: "oauth", timestamp: 1 }] },
  // v7: försökte registrera sig som PT via user_metadata – räknas inte.
  "fejk@test.se": { id: "77777777-0000-4000-8000-000000000002", email: "fejk@test.se", password: "hemligt123", user_metadata: { role: "trainer", name: "Fejk" }, app_metadata: {} },
  // v20: klient som raderar sitt konto (Auth admin-API:t och Storage) och ett konto vars data inte går att ladda.
  "radera@test.se": { id: "22222222-0000-4000-8000-00000000dead", email: "radera@test.se", password: "hemligt123", user_metadata: { role: "client", full_name: "Rut Radera" }, app_metadata: { role: "client" } },
  "intro@test.se": { id: C_INTRO, email: "intro@test.se", password: "hemligt123", user_metadata: { role: "client", full_name: "Ida Intro" }, app_metadata: { role: "client", onboarding_completed: false } },
  "intropt@test.se": { id: T_INTRO, email: "intropt@test.se", password: "hemligt123", user_metadata: { role: "trainer", full_name: "Per Intro" }, app_metadata: { role: "trainer", pt_ready: false, onboarding_completed: false } },
  "trasig@test.se": { id: "22222222-0000-4000-8000-00000000beef", email: "trasig@test.se", password: "hemligt123", user_metadata: { role: "client", full_name: "Trasig Data" }, app_metadata: { role: "client" } },
}
const RADERA = users["radera@test.se"]
const TRASIG = "22222222-0000-4000-8000-00000000beef"
const byId = Object.fromEntries(Object.values(users).map((u) => [u.id, u]))

// v83: Slackbottarna.
const v83 = { outbox: [], runs: [], leads: [] }
function resetV83() {
  v83.outbox = []
  v83.runs = []
  const inMin = (m) => new Date(Date.now() + m * 60_000).toISOString()
  // v85: CRM-samtalen med den som bokade (testet kan byta ut dem via POST /__v83).
  v83.leads = [
    { id: "lead-soon", name: "Sanna Snart", gym: "SATS", city: "Malmö", meeting_at: inMin(10), owner_email: "simon@coavira.test", owner_name: "Simon", no_show: false },
    { id: "lead-later", name: "Leo Senare", gym: null, city: "Lund", meeting_at: inMin(600), owner_email: "max@coavira.test", owner_name: "Max", no_show: false },
  ]
}
const V85_PIPELINE = {
  new_leads: 4,
  moves: [{ from: "new", to: "qualified", count: 3 }, { from: "meeting", to: "customer", count: 1 }],
  won: 1, lost: 2, converted: 1, calls_booked: 3, calls_held: 2, no_shows: 0, dms_sent: 20, replies: 5,
  by_status: { new: 30, qualified: 4, customer: 2 },
}
resetV83()

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url")
const token = (u) =>
  `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: u.id, role: "authenticated", aud: "authenticated", email: u.email, user_metadata: u.user_metadata, app_metadata: u.app_metadata, amr: u.amr ?? [{ method: "password", timestamp: 1 }], exp: Math.floor(Date.now() / 1000) + 3600, iat: Math.floor(Date.now() / 1000), session_id: "s1" })}.c2ln`
const userJson = (u) => ({ id: u.id, aud: "authenticated", role: "authenticated", email: u.email, user_metadata: u.user_metadata, app_metadata: u.app_metadata, created_at: "2026-01-01T00:00:00Z" })
const session = (u) => ({ access_token: token(u), refresh_token: `r-${u.id}`, token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: userJson(u) })

const exercises = [
  { id: "e-squat", name: "Back Squat", muscle_group: "ben", equipment: "Skivstång", video_url: null },
  { id: "e-bench", name: "Bänkpress", muscle_group: "bröst", equipment: "Skivstång", video_url: null },
]
const workout = {
  id: W1, client_id: C1, trainer_id: T1, template_id: null, name: "Testpass", date: TODAY, status: "planned",
  completed_at: null, client_comment: null,
  exercises: [{ id: "we-1", exerciseId: "e-squat", sets: 3, reps: "5", restSec: 0, targetKg: 60 }],
  set_logs: [],
}
const trainerRow = {
  id: T1, city: "Stockholm", specialties: ["styrkelyft"], bio: "Testbio", years_experience: 5, price_per_session: 800,
  offers_remote: true, is_published: true, profile: { full_name: "Elin Test" },
  // v81: aktiverad (Stripe + paket); portalavtalen ej inskickade.
  is_pt_activated: true, wellness_verification_status: "none",
  reviews: [],
}
// Kalender: ett bekräftat pass om två dagar kl. 07 och lediga tider från RPC:n.
const at = (days, h) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(h, 0, 0, 0); return d.toISOString() }
const EV1 = "44444444-0000-4000-8000-000000000001"
const eventRow = {
  id: EV1, trainer_id: T1, client_id: C1, kind: "session", status: "confirmed", title: "PT-pass",
  start_time: at(2, 7), end_time: at(2, 8), mode: "onsite", location: "Gymmet", notes: null,
  workout_id: null, created_by: T1, cancelled_by: null, awaiting: null, previous_start: null, previous_end: null,
}
// Ett preliminärt pass som PT:n flyttat: klienten ska svara (v5).
const EV2 = "44444444-0000-4000-8000-000000000002"
const movedRow = {
  ...eventRow, id: EV2, status: "pending", title: "Marklyft", start_time: at(5, 9), end_time: at(5, 10),
  awaiting: "client", previous_start: at(4, 9), previous_end: at(4, 10),
}
const notificationRows = [{
  id: "55555555-0000-4000-8000-000000000001", user_id: C1, actor_id: T1, kind: "event_rescheduled", event_id: EV2,
  payload: { actor_name: "Elin Test", title: "Marklyft", start: movedRow.start_time, end: movedRow.end_time, previous_start: movedRow.previous_start, previous_end: movedRow.previous_end },
  read_at: null, created_at: new Date(Date.now() - 600e3).toISOString(),
}]
const offerRows = [{
  id: "66666666-0000-4000-8000-000000000001", trainer_id: T1, category: "styrkelyft", title: "Teknikpaket", description: "Tre pass",
  price_sek: 1900, discount_percent: null, valid_until: null, active: true, created_at: `${TODAY}T08:00:00Z`,
}]
const slots = [3, 4].flatMap((d) => [8, 9].map((h) => ({ start_time: at(d, h), end_time: at(d, h + 1) })))
const FEED_TOKEN = "ab".repeat(32)
// v11: tjänster och köp. Sara har köpt 5 pass (3 använda: ett pass + två kalenderpass) men ingen kost.
const S_SINGLE = "99999999-0000-4000-8000-000000000001"
const S_FOOD = "99999999-0000-4000-8000-000000000002"
const CO_PAID = "aaaaaaaa-0000-4000-8000-000000000001"
const CO_NEW = "aaaaaaaa-0000-4000-8000-000000000002"
const serviceRows = [
  { id: S_SINGLE, trainer_id: T1, kind: "single", title: "Enstaka pass", description: "", sessions: 1, includes_nutrition: false, duration_weeks: null, price_sek: 800, active: true },
  { id: S_FOOD, trainer_id: T1, kind: "nutrition", title: "Kostcoaching", description: "Kostschema", sessions: 0, includes_nutrition: true, duration_weeks: 4, price_sek: 1190, active: true },
]
const purchaseRows = [
  { id: "bbbbbbbb-0000-4000-8000-000000000001", checkout_id: CO_PAID, client_id: C1, trainer_id: T1, service_id: null, kind: "package", title: "Program 5 pass", sessions: 5, includes_nutrition: false, price_sek: 3500, status: "paid", created_at: `${TODAY}T08:00:00Z`, paid_at: `${TODAY}T08:01:00Z`, stripe_session_id: "cs_old" },
  { id: "bbbbbbbb-0000-4000-8000-000000000002", checkout_id: CO_NEW, client_id: C1, trainer_id: T1, service_id: S_SINGLE, kind: "single", title: "Enstaka pass", sessions: 1, includes_nutrition: false, price_sek: 800, status: "pending", created_at: `${TODAY}T09:00:00Z`, paid_at: null, stripe_session_id: "cs_test_1" },
]
// v16: varukorg (Sara har en tjänst sparad) och PT Boost (ett obetalt boostköp med Stripe-session).
const cartRows = [{ client_id: C1, service_id: S_SINGLE, trainer_id: T1, added_at: `${TODAY}T07:00:00Z` }]
const BOOST = "cccccccc-0000-4000-8000-000000000001"
const boostRows = [{ id: BOOST, trainer_id: T1, price_sek: 199, duration_days: 7, status: "pending", stripe_session_id: "cs_boost_1", created_at: `${TODAY}T09:00:00Z` }]
// v18: Coavira Plus och inbjudningar. Sara har Plus via en inbjudan hon skickat; Nova är ny (kan lösa in).
const PLUS = "dddddddd-0000-4000-8000-000000000001"
const accounts = {
  [C1]: { referral_code: "SARA7KQ2", coavira_plus_until: null, is_coavira_plus: false, created_at: "2026-01-01T00:00:00Z", referred: false, can_redeem: false },
  [T1]: { referral_code: "ELNA2PT7", coavira_plus_until: null, is_coavira_plus: false, created_at: "2026-01-01T00:00:00Z", referred: false, can_redeem: false },
  [N1]: { referral_code: "NYKUND23", coavira_plus_until: null, is_coavira_plus: false, created_at: new Date().toISOString(), referred: false, can_redeem: true },
}
const account = (uid) => {
  const a = accounts[uid] ?? { referral_code: "XXXXXXXX", coavira_plus_until: null, is_coavira_plus: false, created_at: null, referred: false, can_redeem: false }
  return { ...a, is_plus: a.is_coavira_plus || (a.coavira_plus_until !== null && Date.parse(a.coavira_plus_until) > Date.now()) }
}
const referralRows = [
  { id: "eeeeeeee-0000-4000-8000-000000000001", referrer_id: C1, referred_id: "22222222-0000-4000-8000-000000000009", type: "CLIENT_PLUS", status: "COMPLETED", code: "SARA7KQ2", referrer_rewarded: true, created_at: `${TODAY}T06:00:00Z`, completed_at: `${TODAY}T06:00:00Z` },
]
const plusRows = [{ id: PLUS, user_id: C1, price_sek: 49, days: 30, status: "pending", stripe_session_id: "cs_plus_1", created_at: `${TODAY}T09:00:00Z` }]
// v19: kundursprung per klient hos Elin och Elins koder till befintliga klienter.
const acquisition = { [C1]: "PLATFORM_CLIENT" }
const inviteRows = [
  { id: "ffffffff-0000-4000-8000-000000000001", pt_id: T1, code: "EX-KALLE2", label: "Kalle", is_used: false, used_by: null, used_at: null, expires_at: new Date(Date.now() + 20 * 86_400_000).toISOString(), created_at: `${TODAY}T06:00:00Z` },
]
const resetV19 = () => {
  acquisition[C1] = "PLATFORM_CLIENT"
  delete acquisition[N1]
  const kalle = inviteRows.find((i) => i.code === "EX-KALLE2")
  inviteRows.splice(0, inviteRows.length, Object.assign(kalle, { is_used: false, used_by: null, used_at: null }))
}
const plus30 = (from) => new Date(Math.max(Date.now(), from ? Date.parse(from) : 0) + 30 * 86_400_000).toISOString()
const rpc = {
  attach_boost_session: null,
  attach_plus_session: null,
  calendar_feed_token: FEED_TOKEN,
  available_slots: slots,
  next_available_slots: [{ trainer_id: T1, start_time: slots[0].start_time }],
  attach_checkout_session: null,
}
const SERVICE_KEY = "service-test"

// v22: Stripe Connect. Elin har ett godkänt konto; Nils (T2) börjar från noll.
const t2Row = () => ({ id: T2, city: "", specialties: [], bio: "", years_experience: 0, price_per_session: 0, is_published: false, avatar_url: null, profile: { full_name: byId[T2].user_metadata.full_name }, reviews: [], pt_onboarding_step: 1, pt_onboarding_completed: false, accepts_epassi: false, accepts_benifex: false, accepts_edenred: false, is_pt_activated: false, wellness_verification_status: "none" })
const payouts = {}
const providers = { apple: true, google: true }
// v81: portalverifieringar och uppladdade bevis (wellness-verifications).
const wellnessRows = {}
const wellnessObjects = new Set()
// v76: introts steg för PT:er utan egen fixturrad (Nils har sitt på t2).
const ptFlow = {}
const onboarding = {}
let t2 = t2Row()
function resetV22() {
  t2 = t2Row()
  byId[T2].user_metadata.full_name = "Nils Ny"
  byId[T2].app_metadata.pt_ready = false
  byId[T2].app_metadata.onboarding_completed = false
  delete onboarding[T2]
  for (const k of Object.keys(payouts)) delete payouts[k]
  for (const k of Object.keys(ptFlow)) delete ptFlow[k]
  payouts[T1] = { trainer_id: T1, stripe_account_id: "acct_1ElinTest", details_submitted: true, charges_enabled: true, payouts_enabled: true, requirements_due: [], exempt: false, complete: true }
}
resetV22()

// v31: intro-flödets tillstånd per konto (som profiles + client_goals + legal_acceptances).
const PT_DOCS = ["terms", "privacy", "community", "pt_agreement", "gdpr_dpa"]
// v34: klienter godkänner också avtalet (användarvillkor + integritetspolicy) i intro-flödet.
// v65: communityreglerna ingår i avtalet för båda rollerna.
const CLIENT_DOCS = ["terms", "privacy", "community"]
function resetV31() {
  for (const k of Object.keys(onboarding)) delete onboarding[k]
  onboarding[C_INTRO] = { first_name: "Ida", last_name: "Intro", avatar_url: null, goals_done: false, accepted: [], completed: false, marketing: false, consentLog: [] }
  // Befintlig PT: Stripe och presentation klara sedan tidigare, men saknar profilbild och avtal.
  onboarding[T_INTRO] = { first_name: "Per", last_name: "Intro", avatar_url: null, goals_done: false, accepted: [], completed: false, marketing: false, consentLog: [] }
  payouts[T_INTRO] = { trainer_id: T_INTRO, stripe_account_id: "acct_1PerIntro", details_submitted: true, charges_enabled: true, payouts_enabled: true, requirements_due: [], exempt: false, complete: true }
  byId[C_INTRO].app_metadata.onboarding_completed = false
  byId[T_INTRO].app_metadata.onboarding_completed = false
  byId[T_INTRO].app_metadata.pt_ready = false
}
resetV31()
function onboardingStatus(uid) {
  const o = onboarding[uid]
  const role = byId[uid].app_metadata.role ?? null
  const trainer = role === "trainer"
  return {
    role, first_name: o.first_name, last_name: o.last_name, avatar_url: o.avatar_url,
    profile_done: Boolean(o.first_name && o.last_name && (!trainer || o.avatar_url)),
    goals_done: o.goals_done,
    pt_profile_done: trainer ? Boolean(o.avatar_url) : null,
    payouts_done: trainer ? Boolean(payouts[uid]?.complete) : null,
    terms_version: "2026-12",
    required_documents: trainer ? PT_DOCS : CLIENT_DOCS,
    accepted_documents: o.accepted,
    terms_done: (trainer ? PT_DOCS : CLIENT_DOCS).every((d) => o.accepted.includes(d)),
    marketing_consent: Boolean(o.marketing),
    // v36: fixturkonton räknas som att de redan valt (choiceAt) – /__marketing_unasked tar bort valet.
    marketing_choice_needed: Boolean(role && o.completed && o.choiceAt === null),
    completed: o.completed,
  }
}
// Elins profil räknas som färdig (fixturen har kort bio och ingen bild av andra skäl).
const profileComplete = (id) => {
  if (id === T1) return true
  if (id === T_INTRO) return Boolean(onboarding[T_INTRO]?.avatar_url)
  const r = t2
  return (byId[id].user_metadata.full_name ?? "").trim().length >= 2 && (r.bio ?? "").trim().length >= 40 && (r.specialties ?? []).length >= 1 && Boolean(r.avatar_url)
}
const syncReady = (id) => {
  // v31: avtalen ingår i spärren (för konton som börjat det nya intro-flödet).
  const terms = !onboarding[id] || PT_DOCS.every((d) => onboarding[id].accepted.includes(d))
  byId[id].app_metadata.pt_ready = Boolean(profileComplete(id) && payouts[id]?.complete && terms)
  return byId[id].app_metadata.pt_ready
}
const payoutStatus = (id) => {
  const a = payouts[id]
  return {
    profile_complete: profileComplete(id), stripe_onboarding_complete: Boolean(a?.complete), connected: Boolean(a?.stripe_account_id),
    details_submitted: Boolean(a?.details_submitted), charges_enabled: Boolean(a?.charges_enabled), payouts_enabled: Boolean(a?.payouts_enabled),
    requirements_due: a?.requirements_due?.length ?? 0, exempt: Boolean(a?.exempt), pt_ready: Boolean(profileComplete(id) && a?.complete),
  }
}

function fixtures(uid, table) {
  const client = uid === C1
  switch (table) {
    case "profiles": {
      const meta = byId[uid].user_metadata
      return [{ id: uid, role: byId[uid].app_metadata.role ?? null, full_name: meta.full_name ?? meta.name, ...(onboarding[uid] ? { onboarding_completed: onboarding[uid].completed } : {}) }]
    }
    case "exercises": return exercises
    case "scheduled_workouts": return [workout]
    case "messages": return []
    case "calendar_events": return [eventRow, movedRow]
    case "notifications": return client ? notificationRows : []
    case "trainer_offers": return offerRows
    case "availability_rules": return client ? [] : [{ id: "r1", trainer_id: T1, weekday: 1, date: null, start_local: "08:00:00", end_local: "10:00:00", slot_minutes: 60 }]
    case "nutrition_plans": return []
    case "trainers": return uid === T2 ? [t2] : [{ ...trainerRow, ...(ptFlow[uid] ?? {}) }]
    case "coaching_relationships":
      return [{ trainer_id: T1, client_id: C1, status: "active", goal: "Bli stark", started_at: TODAY, created_at: `${TODAY}T08:00:00Z`, acquisition_type: acquisition[C1], client: { full_name: "Sara Test" } }]
    case "weight_entries": return client ? [] : []
    case "meal_checks": return []
    case "workout_templates": return []
    case "activity_logs": return svc.activity_logs.filter((a) => a.client_id === uid)
    case "activity_days": return []
    case "wearable_connections": return svc.wearable_connections.filter((c) => c.user_id === uid).map(({ provider, status, connected_at, last_synced_at, last_error }) => ({ provider, status: status ?? "active", connected_at: connected_at ?? new Date().toISOString(), last_synced_at: last_synced_at ?? null, last_error: last_error ?? null }))
    case "trainer_services": return serviceRows
    case "trainer_wellness_verifications": return wellnessRows[uid] ? [wellnessRows[uid]] : []
    case "purchases": return purchaseRows
    case "recipes": return []
    case "cart_items": return client ? cartRows : []
    case "trainer_boosts": return client ? [] : boostRows
    case "pt_invites": return uid === T1 ? inviteRows : []
    case "referrals": return referralRows.filter((r) => r.referrer_id === uid || r.referred_id === uid)
    case "plus_purchases": return plusRows.filter((r) => r.user_id === uid)
    default: return []
  }
}

const log = []
// v32: tabeller som servern (service role) skriver i e2e-testerna.
const SVC_KEYS = { wearable_connections: ["user_id", "provider"], wearable_tokens: ["user_id", "provider"], activity_logs: ["client_id", "source", "external_id"], weight_entries: ["client_id", "date"] }
const svc = { wearable_connections: [], wearable_tokens: [], activity_logs: [], weight_entries: [] }
const read = (req) => new Promise((r) => { let d = ""; req.on("data", (c) => (d += c)); req.on("end", () => r(d)) })

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x")
  const cors = {
    "access-control-allow-origin": req.headers.origin ?? "*",
    "access-control-allow-headers": "*",
    "access-control-allow-methods": "GET,POST,PATCH,DELETE,PUT,OPTIONS",
    "access-control-allow-credentials": "true",
    "access-control-expose-headers": "*",
  }
  const send = (status, body, extra = {}) => {
    res.writeHead(status, { "content-type": "application/json", ...cors, ...extra })
    res.end(body === undefined ? "" : JSON.stringify(body))
  }
  if (req.method === "OPTIONS") return send(204)
  const body = await read(req)

  if (url.pathname === "/__log") return send(200, log)
  if (url.pathname === "/__reset") { log.length = 0; return send(200, {}) }
  // Inloggningssätt i Supabase Auth (Apple/Google). /__providers?apple=0 stänger av ett.
  if (url.pathname === "/__providers") {
    for (const k of ["apple", "google"]) if (url.searchParams.has(k)) providers[k] = url.searchParams.get(k) !== "0"
    return send(200, providers)
  }
  if (url.pathname === "/auth/v1/settings") return send(200, { external: { email: true, ...providers }, disable_signup: false })
  if (url.pathname === "/__svc") return send(200, svc)
  if (url.pathname === "/__reset_v32") { for (const k of Object.keys(svc)) svc[k] = []; return send(200, {}) }
  // v18: Plus och inbjudningar som från start, och Nova blir ny igen (ingen roll,
  // kan lösa in en kod) – så att v18-testet kan köras efter supabase-mode och om igen.
  // v21: köp i appen ändrar Elins boost och Saras Plus – återställ för andra test.
  if (url.pathname === "/__reset_v21") {
    trainerRow.boosted_until = null
    Object.assign(accounts[C1], { coavira_plus_until: null })
    return send(200, {})
  }
  if (url.pathname === "/__reset_v22") { resetV22(); delete onboarding[T2]; return send(200, {}) }
  if (url.pathname === "/__reset_v31") { resetV31(); return send(200, {}) }
  if (url.pathname === "/__onboarding") return send(200, onboarding)
  // v36: kontot har aldrig valt om nyhetsbrev (registrerat före frågan fanns).
  // v65: kontot godkände en äldre version av avtalet (före communityreglerna).
  if (url.pathname === "/__agreement_outdated") {
    const u = users[url.searchParams.get("email")]
    if (!u) return send(404, {})
    const trainer = u.app_metadata.role === "trainer"
    const o = onboarding[u.id] ?? (onboarding[u.id] = { first_name: null, last_name: null, avatar_url: null, goals_done: true, accepted: [], completed: true, marketing: false, consentLog: [] })
    o.completed = true
    o.accepted = (trainer ? PT_DOCS : CLIENT_DOCS).filter((d) => d !== "community")
    return send(200, { ok: true })
  }
  if (url.pathname === "/__marketing_unasked") {
    const u = users[url.searchParams.get("email")]
    if (!u) return send(404, {})
    const o = onboarding[u.id] ?? (onboarding[u.id] = { first_name: null, last_name: null, avatar_url: null, goals_done: true, accepted: [], completed: true, marketing: false, consentLog: [] })
    Object.assign(o, { completed: true, marketing: false, choiceAt: null, consentLog: [] })
    return send(200, {})
  }
  if (url.pathname === "/__reset_v20") {
    users[RADERA.email] = RADERA
    byId[RADERA.id] = RADERA
    return send(200, {})
  }
  if (url.pathname === "/__reset_v18") {
    Object.assign(accounts[C1], { coavira_plus_until: null })
    plusRows[0].status = "pending"
    const nova = users["ny@test.se"]
    nova.user_metadata = { name: "Nova Ny" }
    nova.app_metadata = {}
    Object.assign(accounts[N1], { coavira_plus_until: null, referred: false, can_redeem: true })
    referralRows.splice(1)
    resetV19()
    return send(200, {})
  }

  // ---- auth
  if (url.pathname === "/auth/v1/token") {
    const p = JSON.parse(body || "{}")
    if (url.searchParams.get("grant_type") === "password") {
      const u = users[p.email]
      if (!u || u.password !== p.password) return send(400, { code: "invalid_credentials", error_code: "invalid_credentials", msg: "Invalid login credentials" })
      return send(200, session(u))
    }
    if (url.searchParams.get("grant_type") === "refresh_token") {
      const u = byId[String(p.refresh_token).slice(2)]
      return u ? send(200, session(u)) : send(400, { error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" })
    }
  }
  const auth = req.headers.authorization?.split(" ")[1]
  let uid = null
  try { uid = JSON.parse(Buffer.from(auth.split(".")[1], "base64url")).sub } catch {}
  // v29: bildfiltret – servern (service role) laddar upp granskade bilder; webbläsaren får inte.
  if (url.pathname.startsWith("/storage/v1/object/") && !url.pathname.startsWith("/storage/v1/object/list/") && (req.method === "POST" || req.method === "PUT")) {
    const [bucket, ...rest] = url.pathname.slice("/storage/v1/object/".length).split("/")
    const service = req.headers.authorization === `Bearer ${SERVICE_KEY}`
    log.push({ method: req.method, table: `storage.upload.${bucket}`, body: { path: rest.join("/"), service, contentType: req.headers["content-type"], upsert: req.headers["x-upsert"] } })
    // v81: PT:n laddar upp beviset för portalavtalet i sin egen mapp (privat bucket).
    const ownProof = bucket === "wellness-verifications" && uid && rest[0] === uid && byId[uid]?.app_metadata.role === "trainer"
    if (!service && !ownProof) return send(403, { statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" })
    if (ownProof) wellnessObjects.add(rest.join("/"))
    return send(200, { Key: `${bucket}/${rest.join("/")}`, Id: "obj-1" })
  }
  if (url.pathname === "/rest/v1/rpc/can_access_client") {
    const p = JSON.parse(body || "{}")
    return send(200, Boolean(uid) && p.p_client === uid)
  }
  // v20: kontoradering – servern (service role) listar och tar bort filer och raderar användaren.
  if (url.pathname.startsWith("/storage/v1/object/list/")) {
    if (req.headers.authorization !== `Bearer ${SERVICE_KEY}`) return send(403, { message: "permission denied" })
    const bucket = url.pathname.split("/").pop()
    const p = JSON.parse(body || "{}")
    log.push({ method: "POST", table: `storage.list.${bucket}`, body: p })
    // Profilbilden ligger i en fil, chattbilagorna i en undermapp per meddelande.
    if (bucket === "avatars" && p.prefix === RADERA.id) return send(200, [{ name: "profil.jpg", id: "f1" }])
    if (bucket === "chat-attachments" && p.prefix === RADERA.id) return send(200, [{ name: "msg-1", id: null }])
    if (bucket === "chat-attachments" && p.prefix === `${RADERA.id}/msg-1`) return send(200, [{ name: "bild.png", id: "f2" }])
    return send(200, [])
  }
  if (url.pathname.startsWith("/storage/v1/object/") && req.method === "DELETE") {
    if (req.headers.authorization !== `Bearer ${SERVICE_KEY}`) return send(403, { message: "permission denied" })
    const p = JSON.parse(body || "{}")
    log.push({ method: "DELETE", table: `storage.remove.${url.pathname.split("/").pop()}`, body: p })
    return send(200, (p.prefixes ?? []).map((name) => ({ name })))
  }
  if (url.pathname.startsWith("/auth/v1/admin/users/") && req.method === "DELETE") {
    if (req.headers.authorization !== `Bearer ${SERVICE_KEY}`) return send(403, { msg: "not admin" })
    const id = url.pathname.split("/").pop()
    log.push({ method: "DELETE", table: "auth.admin.deleteUser", body: { id } })
    const u = byId[id]
    if (!u) return send(404, { msg: "User not found" })
    delete byId[id]
    delete users[u.email]
    return send(200, {})
  }
  if (url.pathname === "/auth/v1/user") return uid && byId[uid] ? send(200, userJson(byId[uid])) : send(401, { msg: "invalid JWT" })
  if (url.pathname === "/auth/v1/logout") return send(204)
  // v11: bekräftelselänk med token_hash (/auth/confirm → verifyOtp).
  if (url.pathname === "/auth/v1/verify" && req.method === "POST") {
    const p = JSON.parse(body || "{}")
    log.push({ method: "POST", table: "auth.verify", body: p })
    const u = p.token_hash === "th_sara" ? users["sara@test.se"] : p.token_hash === "th_ny" ? users["ny@test.se"] : null
    return u ? send(200, session(u)) : send(403, { code: 403, error_code: "otp_expired", msg: "Email link is invalid or has expired" })
  }
  // v11: servern (service role) markerar en kassa som betald.
  if (url.pathname === "/rest/v1/rpc/mark_checkout_paid" || url.pathname === "/rest/v1/rpc/mark_checkout_refunded") {
    if (req.headers.authorization !== `Bearer ${SERVICE_KEY}`) return send(401, { code: "42501", message: "permission denied" })
    log.push({ method: "RPC", table: url.pathname.split("/").pop(), body: JSON.parse(body || "{}") })
    return send(200, 1)
  }
  // v16: servern (service role) markerar en boost som betald / återbetald.
  if (url.pathname === "/rest/v1/rpc/mark_boost_paid" || url.pathname === "/rest/v1/rpc/mark_boost_refunded") {
    if (req.headers.authorization !== `Bearer ${SERVICE_KEY}`) return send(401, { code: "42501", message: "permission denied" })
    const p = JSON.parse(body || "{}")
    log.push({ method: "RPC", table: url.pathname.split("/").pop(), body: p })
    if (url.pathname.endsWith("refunded")) return send(200, 1)
    if (p.p_amount_sek !== null && p.p_amount_sek !== 199) return send(400, { code: "22023", message: "Beloppet stämmer inte" })
    trainerRow.boosted_until = new Date(Date.now() + 7 * 86_400_000).toISOString()
    boostRows[0].status = "paid"
    return send(200, trainerRow.boosted_until)
  }
  // v18: servern (service role) markerar Coavira Plus som betalt / återbetalt.
  if (url.pathname === "/rest/v1/rpc/mark_plus_paid" || url.pathname === "/rest/v1/rpc/mark_plus_refunded") {
    if (req.headers.authorization !== `Bearer ${SERVICE_KEY}`) return send(401, { code: "42501", message: "permission denied" })
    const p = JSON.parse(body || "{}")
    log.push({ method: "RPC", table: url.pathname.split("/").pop(), body: p })
    if (url.pathname.endsWith("refunded")) return send(200, 1)
    if (p.p_amount_sek !== null && p.p_amount_sek !== 49) return send(400, { code: "22023", message: "Beloppet stämmer inte" })
    if (plusRows[0].status !== "paid") accounts[C1].coavira_plus_until = plus30(accounts[C1].coavira_plus_until)
    plusRows[0].status = "paid"
    return send(200, accounts[C1].coavira_plus_until)
  }
  // "Glömt lösenordet?" / PT väljer lösenord.
  if (url.pathname === "/auth/v1/recover") {
    log.push({ method: "POST", table: "auth.recover", body: JSON.parse(body || "{}"), query: url.search })
    return send(200, {})
  }
  // Registrering: e-postbekräftelse påslagen → användare utan session.
  if (url.pathname === "/auth/v1/signup") {
    const p = JSON.parse(body || "{}")
    log.push({ method: "POST", table: "auth.signup", body: p, query: url.search })
    return send(200, { id: "88888888-0000-4000-8000-000000000001", aud: "authenticated", email: p.email, user_metadata: p.data ?? {}, identities: [{ id: "i1", provider: "email" }], created_at: new Date().toISOString() })
  }

  // ---- kalenderlänk (v10): calendar_feed anropas av servern utan inloggning, med token som nyckel.
  // v65: kontostatus (fixturkontona är inte avstängda).
  // v82: statistiken (webhookarna och appens aktivitetsping) – loggas, svarar true.
  if (["record_revenue_event", "record_subscription_event", "mark_revenue_refunded", "touch_activity"].some((f) => url.pathname === `/rest/v1/rpc/${f}`)) {
    const fn = url.pathname.split("/").pop()
    if (fn !== "touch_activity") log.push({ method: req.method, table: `rpc.${fn}`, body: body ? JSON.parse(body) : null })
    return send(200, true)
  }
  if (url.pathname === "/rest/v1/rpc/my_account_status") {
    return send(200, { suspended: false, suspended_until: null, suspension_reason: null, actions: [] })
  }
  if (url.pathname === "/rest/v1/rpc/calendar_feed") {
    const p = JSON.parse(body || "{}")
    log.push({ method: "RPC", table: "calendar_feed", body: p })
    if (p.p_token !== FEED_TOKEN) return send(200, [])
    return send(200, [{
      id: EV1, title: "PT-pass", start_time: at(2, 7), end_time: at(2, 8), status: "confirmed", kind: "session", mode: "onsite",
      location: "Gymmet", counterpart: "Elin Test", owner_name: "Sara Test", owner_role: "client", updated_at: new Date().toISOString(),
    }])
  }
  // ---- v83: Slackbottarna (servern med service role) – kön, CRM-samtal och säkerhetskörningar i minnet.
  if (url.pathname === "/__v83" && req.method === "POST") {
    const p = JSON.parse(body || "{}")
    if (Array.isArray(p.leads)) v83.leads = p.leads
    return send(200, v83)
  }
  if (url.pathname === "/__v83") return send(200, v83)
  if (url.pathname === "/__reset_v83") { resetV83(); return send(200, {}) }
  if (req.headers.authorization === `Bearer ${SERVICE_KEY}`) {
    const t = url.pathname.match(/^\/rest\/v1\/(rpc\/)?([a-z_]+)$/)
    if (t?.[1] && t[2] === "slack_enqueue") {
      const p = JSON.parse(body || "{}")
      if (!v83.outbox.some((r) => r.dedupe_key === p.p_key)) {
        v83.outbox.push({ id: `ob-${v83.outbox.length + 1}`, bot: p.p_bot, kind: p.p_kind, dedupe_key: p.p_key, payload: p.p_payload ?? {}, created_at: new Date().toISOString(), sent_at: null, attempts: 0, last_error: null })
      }
      return send(200, null)
    }
    if (t?.[1] && t[2] === "record_security_check") {
      const p = JSON.parse(body || "{}")
      const prev = v83.runs.at(-1)?.status ?? null
      v83.runs.push({ status: p.p_status, checks: p.p_checks, commit_sha: p.p_commit, run_url: p.p_run_url })
      return send(200, prev)
    }
    // v85: mötesbotens rapporter.
    if (t?.[1] && t[2] === "slack_crm_meetings") {
      const p = JSON.parse(body || "{}")
      return send(200, v83.leads.filter((l) => l.meeting_at && Date.parse(l.meeting_at) >= Date.parse(p.p_from) && Date.parse(l.meeting_at) < Date.parse(p.p_to)))
    }
    if (t?.[1] && t[2] === "slack_pipeline_summary") return send(200, V85_PIPELINE)
    if (!t?.[1] && t?.[2] === "slack_outbox") {
      // PostgREST-filtren som servern använder: is.null, eq/neq, in/not.in, lt.
      const list = (v) => v.replace(/^(not\.)?in\.\(|\)$/g, "").split(",").map((x) => x.replace(/^"|"$/g, ""))
      const match = (r) =>
        [...url.searchParams.entries()].every(([k, v]) => {
          if (["select", "order", "limit", "offset"].includes(k)) return true
          const cur = r[k]
          if (v === "is.null") return cur === null
          if (v.startsWith("eq.")) return String(cur) === v.slice(3)
          if (v.startsWith("neq.")) return String(cur) !== v.slice(4)
          if (v.startsWith("lt.")) return Number(cur) < Number(v.slice(3))
          if (v.startsWith("not.in.")) return !list(v).includes(String(cur))
          if (v.startsWith("in.")) return list(v).includes(String(cur))
          return true
        })
      const rows = v83.outbox.filter(match)
      if (req.method === "HEAD" || (req.method === "GET" && (req.headers.prefer ?? "").includes("count=exact") && url.searchParams.get("select") === "id")) {
        return send(200, req.method === "HEAD" ? undefined : [], { "content-range": `0-${Math.max(rows.length - 1, 0)}/${rows.length}` })
      }
      if (req.method === "GET") return send(200, rows.slice(0, Number(url.searchParams.get("limit") ?? 1000)))
      if (req.method === "PATCH") {
        const patch = JSON.parse(body || "{}")
        for (const r of rows) Object.assign(r, patch)
        return (req.headers.prefer ?? "").includes("return=representation") ? send(200, rows) : send(204)
      }
    }
  }
  // ---- rest
  // v21: köp i appen – servern (service role) läser rollen och skriver Plus/Boost från RevenueCat.
  if (req.headers.authorization === `Bearer ${SERVICE_KEY}`) {
    const rest = url.pathname.match(/^\/rest\/v1\/(rpc\/)?([a-z_]+)$/)
    // v23: rate limiting – testerna stoppas aldrig.
    if (rest && rest[1] && rest[2] === "hit_rate_limit") return send(200, true)
    if (rest && !rest[1] && rest[2] === "profiles" && req.method === "GET") {
      const id = (url.searchParams.get("id") ?? "").replace(/^eq\./, "")
      const u = byId[id]
      const row = u ? { role: u.app_metadata.role ?? null } : null
      return (req.headers.accept ?? "").includes("vnd.pgrst.object") ? (row ? send(200, row) : send(406, { code: "PGRST116", message: "no rows" })) : send(200, row ? [row] : [])
    }
    // v22: Stripe Connect – utbetalningskonton (bara servern).
    if (rest && !rest[1] && rest[2] === "trainer_payout_accounts" && req.method === "GET") {
      const id = (url.searchParams.get("trainer_id") ?? "").replace(/^eq\./, "")
      log.push({ method: "GET", table: "trainer_payout_accounts", query: url.search })
      const a = payouts[id]
      const row = a ? { stripe_account_id: a.stripe_account_id, charges_enabled: a.charges_enabled, exempt: a.exempt } : null
      return (req.headers.accept ?? "").includes("vnd.pgrst.object") ? (row ? send(200, row) : send(406, { code: "PGRST116", message: "no rows" })) : send(200, row ? [row] : [])
    }
    if (rest?.[1] && rest[2] === "attach_stripe_account") {
      const p = JSON.parse(body || "{}")
      log.push({ method: "RPC", table: rest[2], body: p })
      if (byId[p.p_trainer]?.app_metadata.role !== "trainer") return send(403, { code: "42501", message: "Bara PT-konton tar emot utbetalningar" })
      payouts[p.p_trainer] ??= { trainer_id: p.p_trainer, stripe_account_id: p.p_account, details_submitted: false, charges_enabled: false, payouts_enabled: false, requirements_due: [], exempt: false, complete: false }
      return send(200, payouts[p.p_trainer].stripe_account_id)
    }
    if (rest?.[1] && rest[2] === "apply_stripe_account") {
      const p = JSON.parse(body || "{}")
      log.push({ method: "RPC", table: rest[2], body: p })
      const a = Object.values(payouts).find((x) => x.stripe_account_id === p.p_account)
      if (!a) return send(200, null)
      Object.assign(a, { details_submitted: p.p_details, charges_enabled: p.p_charges, payouts_enabled: p.p_payouts, requirements_due: p.p_due ?? [] })
      a.complete ||= Boolean(p.p_details && p.p_charges)
      return send(200, { trainer_id: a.trainer_id, complete: a.complete, pt_ready: syncReady(a.trainer_id) })
    }
    if (rest?.[1] && ["apply_store_plus", "apply_store_boost", "revoke_store_boost"].includes(rest[2])) {
      const p = JSON.parse(body || "{}")
      log.push({ method: "RPC", table: rest[2], body: p })
      if (rest[2] === "apply_store_plus") {
        if (accounts[p.p_user]) Object.assign(accounts[p.p_user], { coavira_plus_until: p.p_until })
        return send(200, p.p_until)
      }
      if (rest[2] === "apply_store_boost") {
        if (byId[p.p_user]?.app_metadata.role !== "trainer") return send(403, { code: "42501", message: "PT Boost gäller PT-konton" })
        trainerRow.boosted_until = new Date(Date.now() + p.p_days * 86_400_000).toISOString()
        return send(200, trainerRow.boosted_until)
      }
      return send(200, null)
    }
  }
  // v32: servern (service role) – Strava-anslutning, tokens och aktiviteter i minnet.
  {
    const t = url.pathname.match(/^\/rest\/v1\/([a-z_]+)$/)?.[1]
    if (t && t in svc && req.headers.authorization === `Bearer ${SERVICE_KEY}`) {
      const filters = [...url.searchParams.entries()].filter(([, v]) => v.startsWith("eq.")).map(([k, v]) => [k, v.slice(3)])
      const match = (r) => filters.every(([k, v]) => String(r[k]) === v)
      if (req.method === "GET") {
        const rows = svc[t].filter(match)
        if ((req.headers.accept ?? "").includes("vnd.pgrst.object")) return rows[0] ? send(200, rows[0]) : send(406, { code: "PGRST116", message: "0 rows" })
        return send(200, rows)
      }
      const p = body ? JSON.parse(body) : null
      log.push({ method: req.method, table: `svc.${t}`, query: url.search, body: p })
      if (req.method === "POST") {
        const keys = SVC_KEYS[t]
        for (const row of Array.isArray(p) ? p : [p]) {
          const i = svc[t].findIndex((r) => keys.every((k) => String(r[k]) === String(row[k])))
          if (i >= 0) svc[t][i] = { ...svc[t][i], ...row }
          else svc[t].push({ id: crypto.randomUUID(), ...row })
        }
        return send(201, [])
      }
      if (req.method === "PATCH") {
        svc[t].forEach((r, i) => match(r) && (svc[t][i] = { ...r, ...p }))
        return send(204)
      }
      if (req.method === "DELETE") {
        const removed = svc[t].filter(match)
        svc[t] = svc[t].filter((r) => !match(r))
        // Som triggern i databasen: koppla från Strava tar bort passen därifrån.
        if (t === "wearable_connections") for (const r of removed) if (r.provider === "strava") svc.activity_logs = svc.activity_logs.filter((a) => !(a.client_id === r.user_id && a.source === "strava"))
        return send(204)
      }
    }
  }
  // v29: servern (service role) loggar stoppade/flaggade bilder.
  if (url.pathname === "/rest/v1/moderation_events" && req.method === "POST") {
    if (req.headers.authorization !== `Bearer ${SERVICE_KEY}`) return send(403, { code: "42501", message: "permission denied for table moderation_events" })
    log.push({ method: "POST", table: "moderation_events", body: JSON.parse(body || "{}") })
    return send(201, [])
  }
  const m = url.pathname.match(/^\/rest\/v1\/(rpc\/)?([a-z_]+)$/)
  if (m) {
    if (!uid || !byId[uid]) return send(401, { code: "PGRST301", message: "JWT required" })
    const table = m[2]
    if (m[1] && table === "complete_onboarding") {
      const p = JSON.parse(body || "{}")
      log.push({ method: "RPC", table, body: p })
      if (p.p_role !== "client") return send(403, { code: "42501", message: "PT-konton skapas av Coavira och kan inte registreras i appen" })
      Object.assign(byId[uid].user_metadata, { role: p.p_role, full_name: p.p_full_name ?? byId[uid].user_metadata.full_name ?? byId[uid].user_metadata.name, phone: p.p_phone })
      byId[uid].app_metadata.role = p.p_role
      return send(200, null)
    }
    // v76: PT-introt i tre steg (samma regler som databasen, förenklat).
    if (m[1] && ["set_pt_onboarding_step", "save_pt_account_step", "finish_pt_onboarding"].includes(table)) {
      const p = JSON.parse(body || "{}")
      log.push({ method: "RPC", table, body: p })
      const err = (message, code = "23514") => send(400, { code, message, details: null, hint: null })
      if (byId[uid].app_metadata.role !== "trainer") return err("Bara PT:er", "42501")
      const row = uid === T2 ? t2 : (ptFlow[uid] ??= { pt_onboarding_step: 1, pt_onboarding_completed: false })
      const done = byId[uid].app_metadata.onboarding_completed !== false
      const o = onboarding[uid] ?? (onboarding[uid] = { first_name: null, last_name: null, avatar_url: null, goals_done: false, accepted: done ? [...PT_DOCS] : [], completed: done, marketing: false, consentLog: [] })
      if (table === "set_pt_onboarding_step") {
        if (!(p.p_step >= 1 && p.p_step <= 3)) return err("Okänt steg", "22023")
        if (!row.pt_onboarding_completed) row.pt_onboarding_step = p.p_step
        return send(200, p.p_step)
      }
      if (table === "save_pt_account_step") {
        const first = String(p.p_first_name ?? "").trim()
        const last = String(p.p_last_name ?? "").trim()
        if (!first || !last) return err("Fyll i förnamn och efternamn")
        Object.assign(o, { first_name: first, last_name: last })
        byId[uid].user_metadata.full_name = `${first} ${last}`
        Object.assign(row, { accepts_epassi: Boolean(p.p_epassi), accepts_benifex: Boolean(p.p_benifex), accepts_edenred: Boolean(p.p_edenred), pt_onboarding_step: Math.max(row.pt_onboarding_step ?? 1, 2) })
        if (uid === T2) t2.profile = { full_name: `${first} ${last}` }
        return send(200, 2)
      }
      // finish_pt_onboarding: namn och godkänt PT-avtal – Stripe och profilbild kan vänta.
      const st = onboardingStatus(uid)
      if (!st.first_name || !st.last_name) return err("Fyll i förnamn och efternamn")
      if (!st.terms_done) return err("Godkänn PT-avtalet för att fortsätta")
      o.completed = true
      // Nyhetsbrevet väljs inte i PT-introt (v76) – frågan i portalen (v36) visas efteråt.
      if (o.choiceAt === undefined) o.choiceAt = null
      Object.assign(row, { pt_onboarding_completed: true, pt_onboarding_step: 3 })
      byId[uid].app_metadata.onboarding_completed = true
      return send(200, onboardingStatus(uid))
    }
    // v31: intro-flödet (samma regler som databasen, förenklat).
    if (m[1] && ["my_onboarding_status", "save_profile_step", "accept_legal_documents", "accept_user_agreement", "set_marketing_consent", "finish_onboarding"].includes(table)) {
      const p = JSON.parse(body || "{}")
      log.push({ method: "RPC", table, body: p })
      const trainer = byId[uid].app_metadata.role === "trainer"
      // Fixturkonton som redan gjort intro-flödet har godkänt nuvarande avtal (v65: inkl. communityreglerna).
      const done = byId[uid].app_metadata.onboarding_completed !== false
      const o = onboarding[uid] ?? (onboarding[uid] = { first_name: null, last_name: null, avatar_url: null, goals_done: false, accepted: done ? [...(trainer ? PT_DOCS : CLIENT_DOCS)] : [], completed: done, marketing: false, consentLog: [] })
      const err = (message, code = "23514") => send(400, { code, message, details: null, hint: null })
      if (table === "save_profile_step") {
        const first = String(p.p_first_name ?? "").trim()
        const last = String(p.p_last_name ?? "").trim()
        if (!first) return err("Ange ditt förnamn")
        if (!last) return err("Ange ditt efternamn")
        if (p.p_avatar_url && !String(p.p_avatar_url).includes(`/storage/v1/object/public/avatars/${uid}/`)) return err("Profilbilden måste laddas upp i appen (bildfiltret granskar den)", "42501")
        if (trainer && !p.p_avatar_url && !o.avatar_url) return err("Lägg till en profilbild – klienterna ser den när de hittar dig")
        Object.assign(o, { first_name: first, last_name: last, avatar_url: p.p_avatar_url || o.avatar_url })
        byId[uid].user_metadata.full_name = `${first} ${last}`
        // v22-PT:n Nils: profilbilden sitter på PT-profilen (spärren räknas om).
        if (uid === T2) {
          t2.avatar_url = o.avatar_url
          t2.profile = { full_name: `${first} ${last}` }
          syncReady(T2)
        }
      }
      if (table === "accept_legal_documents") {
        const docs = trainer ? PT_DOCS : CLIENT_DOCS
        if (!docs.every((d) => (p.p_documents ?? []).includes(d))) return err("Godkänn alla villkor och avtal för att fortsätta")
        o.accepted = [...docs]
      }
      // v34: ett godkännande för hela användaravtalet + valfritt nyhetsbrev.
      if (table === "accept_user_agreement") {
        o.accepted = [...(trainer ? PT_DOCS : CLIENT_DOCS)]
        o.choiceAt = new Date().toISOString()
        if (p.p_marketing && !o.marketing) {
          o.marketing = true
          o.consentLog.push({ granted: true, source: "onboarding" })
        }
      }
      if (table === "set_marketing_consent") {
        const granted = Boolean(p.p_granted)
        const source = p.p_source ?? "settings"
        if (!["settings", "prompt"].includes(source)) return err("Okänd källa")
        if (granted !== Boolean(o.marketing) || source === "prompt") o.consentLog.push({ granted, source })
        o.choiceAt = new Date().toISOString()
        o.marketing = granted
        return send(200, granted)
      }
      if (table === "finish_onboarding") {
        const st = onboardingStatus(uid)
        if (!st.profile_done) return err("Steg 1 (namn och profilbild) är inte klart")
        if (!trainer && !st.goals_done) return err("Sätt dina mål först")
        if (trainer && !st.payouts_done) return err("Koppla utbetalningar via Stripe först")
        if (!st.terms_done) return err("Godkänn användaravtalet för att fortsätta")
        o.completed = true
        byId[uid].app_metadata.onboarding_completed = true
        if (trainer) byId[uid].app_metadata.pt_ready = uid === T2 ? syncReady(T2) : true
      }
      return send(200, onboardingStatus(uid))
    }
    if (m[1] && table === "create_checkout") {
      const p = JSON.parse(body || "{}")
      log.push({ method: "RPC", table, body: p })
      // v17: antal (enstaka pass). v19: serviceavgift 5 % för befintliga klienter, annars 10 % (som create_checkout).
      const lines = p.p_service_ids.map((id, i) => ({ s: serviceRows.find((x) => x.id === id), qty: p.p_quantities?.[i] ?? 1 })).filter((l) => l.s)
      const subtotal = lines.reduce((a, l) => a + l.s.price_sek * l.qty, 0)
      const pct = acquisition[uid] === "EXISTING_CLIENT" ? 5 : 10
      const fee = Math.floor((subtotal * pct + 50) / 100)
      return send(200, {
        checkout_id: CO_NEW,
        trainer_id: T1,
        acquisition_type: acquisition[uid] ?? "PLATFORM_CLIENT",
        subtotal_sek: subtotal,
        fee_percent: pct,
        service_fee_sek: fee,
        total_sek: subtotal + fee,
        lines: lines.map(({ s: x, qty }) => ({ purchase_id: x.id, title: x.title, kind: x.kind, quantity: qty, unit_price_sek: x.price_sek, price_sek: x.price_sek * qty })),
      })
    }
    if (m[1] && table === "create_boost_checkout") {
      log.push({ method: "RPC", table, body: null })
      if (uid !== T1) return send(403, { code: "42501", message: "Bara PT:er kan boosta sin profil" })
      return send(200, { boost_id: BOOST, trainer_id: T1, price_sek: 199, duration_days: 7, boosted_until: trainerRow.boosted_until ?? null })
    }
    if (m[1] && table === "create_pt_invite") {
      const p = JSON.parse(body || "{}")
      log.push({ method: "RPC", table, body: p })
      if (uid !== T1) return send(403, { code: "42501", message: "Bara verifierade PT:er kan bjuda in klienter" })
      const row = { id: "ffffffff-0000-4000-8000-000000000002", pt_id: T1, code: "EX-NYKD23", label: p.p_label ?? null, is_used: false, used_by: null, used_at: null, expires_at: new Date(Date.now() + 30 * 86_400_000).toISOString(), created_at: new Date().toISOString() }
      inviteRows.unshift(row)
      return send(200, { id: row.id, code: row.code, label: row.label, expires_at: row.expires_at, created_at: row.created_at })
    }
    if (m[1] && table === "redeem_pt_invite") {
      const p = JSON.parse(body || "{}")
      log.push({ method: "RPC", table, body: p })
      if (byId[uid].app_metadata.role !== "client") return send(200, { ok: false, error: "Bara klientkonton kan använda en inbjudningskod från en PT" })
      const inv = inviteRows.find((i) => i.code === p.p_code)
      if (!inv || inv.is_used) return send(200, { ok: false, error: "Koden finns inte eller har redan använts" })
      if (acquisition[uid] === "EXISTING_CLIENT") return send(200, { ok: false, error: "Du är redan kopplad till PT:n som befintlig klient" })
      if (purchaseRows.some((x) => x.client_id === uid && x.status === "paid")) return send(200, { ok: false, error: "Du har redan köpt hos PT:n via Coavira – koden gäller klienter som PT:n hade innan" })
      Object.assign(inv, { is_used: true, used_by: uid, used_at: new Date().toISOString() })
      acquisition[uid] = "EXISTING_CLIENT"
      return send(200, { ok: true, trainer_id: T1, trainer_name: "Elin Test", acquisition_type: "EXISTING_CLIENT" })
    }
    if (m[1] && table === "my_payout_status") return send(200, byId[uid].app_metadata.role === "trainer" ? payoutStatus(uid) : null)
    // v81: aktiveringen (Stripe + minst ett aktivt paket) och portalverifieringen.
    if (m[1] && table === "my_activation_status") {
      if (byId[uid]?.app_metadata.role !== "trainer") return send(200, null)
      const stripe = uid === T1 || Boolean(payouts[uid]?.charges_enabled)
      const count = serviceRows.filter((x) => x.trainer_id === uid && x.active !== false).length
      return send(200, { stripe_charges_enabled: stripe, active_packages_count: count, is_pt_activated: stripe && count > 0 })
    }
    if (m[1] && table === "submit_wellness_verification") {
      const p = JSON.parse(body || "{}")
      log.push({ method: "RPC", table, body: p })
      const t = uid === T2 ? t2 : uid === T1 ? trainerRow : null
      if (!t) return send(403, { code: "42501", message: "Bara PT:er kan verifiera friskvårdsportaler" })
      if (!p.p_attested) return send(400, { code: "23514", message: "Intyga att ditt företag har ett aktivt samarbetsavtal med portalen" })
      if (!wellnessObjects.has(p.p_proof_path) || !String(p.p_proof_path).startsWith(`${uid}/`)) return send(400, { code: "23514", message: "Ladda upp en skärmdump eller avtalsbekräftelse" })
      const portals = ["epassi", "benifex", "edenred"].filter((k) => t[`accepts_${k}`])
      if (!portals.length) return send(400, { code: "23514", message: "Välj minst en portal" })
      wellnessRows[uid] = { wellness_merchant_id: p.p_merchant_id, status: "pending", review_note: null, portals, submitted_at: new Date().toISOString() }
      t.wellness_verification_status = "pending"
      return send(200, "pending")
    }
    if (m[1] && table === "my_account") { log.push({ method: "RPC", table, body: null }); return send(200, account(uid)) }
    if (m[1] && table === "redeem_referral") {
      const p = JSON.parse(body || "{}")
      log.push({ method: "RPC", table, body: p })
      const mine = accounts[uid]
      const referrer = Object.keys(accounts).find((id) => accounts[id].referral_code === p.p_code)
      if (!referrer) return send(400, { code: "P0002", message: "Inbjudningskoden finns inte" })
      if (referrer === uid) return send(400, { code: "22023", message: "Du kan inte använda din egen kod" })
      if (!mine?.can_redeem) return send(400, { code: "22023", message: "Du har redan använt en inbjudningskod" })
      const role = byId[uid].app_metadata.role
      if (role !== byId[referrer].app_metadata.role) return send(400, { code: "22023", message: "Koden gäller inte för din kontotyp" })
      mine.can_redeem = false
      mine.referred = true
      mine.coavira_plus_until = plus30(mine.coavira_plus_until)
      accounts[referrer].coavira_plus_until = plus30(accounts[referrer].coavira_plus_until)
      const row = { id: "eeeeeeee-0000-4000-8000-000000000002", referrer_id: referrer, referred_id: uid, type: "CLIENT_PLUS", status: "COMPLETED", code: p.p_code, referrer_rewarded: true, created_at: new Date().toISOString(), completed_at: new Date().toISOString() }
      referralRows.push(row)
      return send(200, { id: row.id, type: row.type, status: row.status, coavira_plus_until: mine.coavira_plus_until })
    }
    if (m[1] && table === "create_plus_checkout") {
      log.push({ method: "RPC", table, body: null })
      if (byId[uid].app_metadata.role !== "client") return send(403, { code: "42501", message: "Coavira Plus är för klientkonton" })
      return send(200, { purchase_id: PLUS, user_id: uid, price_sek: 49, days: 30 })
    }
    if (m[1] && table in rpc) { log.push({ method: "RPC", table, body: body ? JSON.parse(body) : null }); return send(200, rpc[table]) }
    // v20: ett konto vars data inte går att läsa – appen ska visa ett felmeddelande, inte en blank sida.
    if (uid === TRASIG && table === "profiles") return send(403, { code: "42501", message: "permission denied for table profiles" })
    if (req.method === "GET") {
      const rows = fixtures(uid, table)
      if ((req.headers.accept ?? "").includes("vnd.pgrst.object")) return send(200, rows[0])
      return send(200, rows)
    }
    const entry = { method: req.method, table, query: url.search, body: body ? JSON.parse(body) : null, prefer: req.headers.prefer ?? "" }
    // Simulerat RLS-avslag för att testa permanenta fel.
    if (table === "messages" && entry.body?.body === "NEKA") {
      log.push({ ...entry, rejected: true })
      return send(403, { code: "42501", message: 'new row violates row-level security policy for table "messages"', details: null, hint: null })
    }
    log.push(entry)
    if (table === "client_goals" && req.method === "POST" && onboarding[uid]) onboarding[uid].goals_done = true
    // v22: Nils profil (onboardingens steg 1) – som databasens triggrar.
    if (uid === T2 && req.method === "PATCH" && table === "trainers") { Object.assign(t2, entry.body); syncReady(T2) }
    if (uid === T1 && req.method === "PATCH" && table === "trainers") {
      const b = entry.body ?? {}
      for (const k of ["accepts_epassi", "accepts_benifex", "accepts_edenred"]) if (k in b) trainerRow[k] = b[k]
    }
    if (uid === T2 && req.method === "PATCH" && table === "profiles" && entry.body?.full_name !== undefined) {
      byId[T2].user_metadata.full_name = entry.body.full_name
      t2.profile = { full_name: entry.body.full_name }
      syncReady(T2)
    }
    return send(req.method === "POST" ? 201 : 204, req.method === "POST" ? [] : undefined)
  }
  if (url.pathname.startsWith("/realtime/")) return send(404, {})
  send(404, { message: `mock: ${req.method} ${url.pathname}` })
}).listen(54321, () => console.log("mock supabase on :54321"))
