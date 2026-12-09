/**
 * Domänmodeller för PT-plattformen.
 *
 * Typerna speglar tabellerna i `supabase/migrations/` så att mock-lagret kan bytas
 * mot en riktig backend utan att UI:t behöver ändras. Datum lagras som ISO-strängar
 * (`YYYY-MM-DD` för dagar, full ISO för tidpunkter).
 */

export type ID = string
export type ISODate = string // YYYY-MM-DD
export type ISODateTime = string

export const SPECIALTIES = [
  "hyrox",
  "styrkelyft",
  "viktminskning",
  "rehab",
  "kalisthenics",
  "postnatal",
  "lopning",
  "bodybuilding",
  "cykling",
  "kondition",
  "kost",
] as const
export type Specialty = (typeof SPECIALTIES)[number]

export const SPECIALTY_LABEL: Record<Specialty, string> = {
  hyrox: "Hyrox",
  styrkelyft: "Styrkelyft",
  viktminskning: "Viktminskning",
  rehab: "Rehab",
  kalisthenics: "Kalisthenics",
  postnatal: "Post-natal",
  lopning: "Löpning",
  bodybuilding: "Bodybuilding",
  cykling: "Cykling",
  kondition: "Kondition",
  kost: "Kost & nutrition",
}

export type CoachingMode = "remote" | "onsite" | "both"

export const COACHING_MODE_LABEL: Record<CoachingMode, string> = {
  remote: "Distanscoaching",
  onsite: "På plats",
  both: "Distans och på plats",
}

export const offersRemote = (m: CoachingMode) => m === "remote" || m === "both"
export const offersOnsite = (m: CoachingMode) => m === "onsite" || m === "both"

export interface Review {
  id: ID
  author: string
  rating: 1 | 2 | 3 | 4 | 5
  text: string
  date: ISODate
}

export interface Trainer {
  id: ID
  name: string
  city: string
  specialties: Specialty[]
  bio: string
  yearsExperience: number
  pricePerSession: number // SEK
  rating: number
  reviews: Review[]
  /** Lediga bokningsbara tider (ISO). */
  coachingMode: CoachingMode
  /** Minsta framförhållning för bokningar (minuter). */
  minNoticeMinutes?: number
  /** Profilbild: publik URL, data-URL (demo) eller null. */
  avatarUrl?: string
  certifications: string[]
  /** Syns i PT-sökningen först när PT:n publicerat profilen. */
  isPublished: boolean
  /** Vad PT:n erbjuder. En kost-PT säljer inga pass och en tränings-PT ingen kost. */
  offersTraining: boolean
  offersNutrition: boolean
  /** PT Boost: utvald (först i Hitta PT och i rekommendationer) till och med denna tid (ISO). */
  boostedUntil?: string
  /** v51: PT:ns hemsida (https://…) och Instagramnamn (utan @). */
  websiteUrl?: string
  instagram?: string
  /** v75: PT:n tar emot betalning via egna portalavtal (friskvårdsbidrag). */
  acceptsEpassi?: boolean
  acceptsBenifex?: boolean
  acceptsEdenred?: boolean
  /** v76: Stripe-utbetalningarna är klara (trainers.stripe_onboarding_complete). Saknas i demoläget. */
  payoutsReady?: boolean
  /**
   * v81: aktiverad PT – Stripe tar emot kort och minst ett aktivt paket. Bara
   * aktiverade PT:er syns i Hitta PT och kan bjuda in klienter. Saknas = aktiverad (demodata).
   */
  isPtActivated?: boolean
  /** v81: portalavtalen (ePassi/Benifex/Edenred) granskade av Coavira. Publika badges kräver "verified". */
  wellnessVerificationStatus?: WellnessVerificationStatus
}

export type WellnessVerificationStatus = "none" | "pending" | "verified" | "rejected"

export type ClientStatus = "active" | "paused" | "pending"

/** En klients relation med en PT. En klient kan ha flera PT:er samtidigt. */
export interface CoachingRelationship {
  trainerId: ID
  clientId: ID
  status: ClientStatus | "ended"
  goal: string
  startDate: ISODate
  /** Hur klienten kom till PT:n – styr serviceavgiften (saknas = PLATFORM_CLIENT). */
  acquisition?: AcquisitionType
  /** v75: klienten betalar i appen eller via eget friskvårdsavtal (saknas = "coavira"). */
  paymentSource?: PaymentSource
}

/** v75: "external_wellness" = klienten betalar PT:n via ePassi, Benifex m.fl. – ingen avgift till Coavira. */
export type PaymentSource = "coavira" | "external_wellness"

/** EXISTING_CLIENT: kopplad med PT:ns kod (5 % avgift). PLATFORM_CLIENT: hittade PT:n i appen (10 %). */
export type AcquisitionType = "EXISTING_CLIENT" | "PLATFORM_CLIENT"

/** PT:ns engångskod till en befintlig klient (pt_invites). */
export interface PtInvite {
  id: ID
  trainerId: ID
  /** EX-XXXXXX */
  code: string
  /** PT:ns anteckning, t.ex. klientens förnamn. */
  label?: string
  isUsed: boolean
  usedBy?: ID
  usedAt?: string
  expiresAt: string
  createdAt: string
}

export interface WeightEntry {
  date: ISODate
  kg: number
}

export interface Client {
  id: ID
  name: string
  /**
   * Klientens "huvud-PT" (den första aktiva). Alla PT-relationer finns i
   * AppData.relationships – en klient kan ha flera PT:er samtidigt.
   */
  trainerId: ID | null
  goal: string
  status: ClientStatus
  startDate: ISODate
  weightLog: WeightEntry[]
  /** Intressen/träningsområden (nycklar i src/lib/interests.ts). Syns för klientens PT:er. */
  interests?: string[]
  /** Vad klienten vill utveckla, med egna ord. */
  focus?: string
  /** Profilbild (https-adress eller data-URL i demoläget). Syns för klientens PT:er. */
  avatarUrl?: string
}

/** En loggad mätpunkt, t.ex. "Bästa tid på milen". Tider lagras i sekunder. */
export interface ProgressEntry {
  id: ID
  clientId: ID
  metric: string
  value: number
  date: ISODate
  note?: string
}

export type MuscleGroup =
  | "ben"
  | "bröst"
  | "rygg"
  | "axlar"
  | "armar"
  | "bål"
  | "helkropp"
  | "kondition"

export interface Exercise {
  id: ID
  name: string
  muscleGroup: MuscleGroup
  equipment: string
  /** Äldre fält (exercises.video_url). Används inte – guiden är appens animation (v61). */
  videoUrl?: string
  /** Egen övning (custom_exercises) – saknas för övningsbanken. */
  custom?: CustomExerciseInfo
  /**
   * v43: muskelgruppen i övningslistan (Biceps, Säte, Vader …) som användaren
   * valt för en egen övning. Saknas den räknas den fram ur namnet (exercises/groups.ts).
   */
  displayGroup?: ExerciseDisplayGroup
  /** v58: saknas = styrka. */
  trackingType?: TrackingType
  modality?: Modality
  /** v58: standardmål när övningen läggs i ett pass, t.ex. SkiErg 1000 m, Wall Balls 100 reps. */
  defaults?: { distanceM?: number; reps?: string; sets?: number; restSec?: number; paceSecPerKm?: number }
  /** v58: namn per språk (löpövningar – Hyrox-stationerna heter samma överallt). */
  names?: Partial<Record<"sv" | "en" | "es" | "fr" | "de", string>>
}

/** Muskelgrupperna i övningslistan (src/lib/exercises/groups.ts). */
export type ExerciseDisplayGroup =
  | "brost"
  | "rygg"
  | "axlar"
  | "biceps"
  | "triceps"
  | "underarmar"
  | "ben"
  | "baksida"
  | "sate"
  | "vader"
  | "mage"
  | "helkropp"
  | "kondition"
  /** v58: löpning och Hyrox-stationer får egna grupper i övningslistan. */
  | "lopning"
  | "hyrox"

/**
 * v58: hur en övning loggas – styr vilka fält som visas (bara de som hör till övningen).
 *   strength      Set × Reps × Vikt
 *   running       Distans (km) × Tempo (min/km) / Tid × Vila
 *   conditioning  Distans (m) eller Reps/Kalorier × Varv (Hyrox-stationer, ergometrar)
 */
export type TrackingType = "strength" | "running" | "conditioning"
/** v58: träningsform – filtret Alla/Styrka/Löpning/Hyrox. */
export type Modality = "strength" | "running" | "hyrox" | "conditioning"

export type WeightUnit = "kg" | "lbs"

/** Egen övning: vem som lagt till den och förslagen när den läggs i ett pass. */
export interface CustomExerciseInfo {
  ownerId: ID
  /** Startvikt / standardvikt i `weightUnit`. */
  defaultWeight?: number
  weightUnit: WeightUnit
  defaultSets: number
  defaultReps: string
  createdAt: string
}

/** Del av passet: uppvärmning, huvudpass (standard) eller nedvarvning. */
export type WorkoutSection = "warmup" | "main" | "cooldown"

/** En övning i ett pass, med PT:ns målvärden. */
export interface WorkoutExercise {
  id: ID
  exerciseId: ID
  /** Valfri del av passet; saknas = huvudpass. */
  section?: WorkoutSection
  sets: number
  /** Fritext så att intervall fungerar, t.ex. "8–10" eller "AMRAP". */
  reps: string
  /**
   * Eget rep-mål per set (pyramid, drop-set …), t.ex. ["12", "10", "8"].
   * Saknas eller tomt för ett set = `reps` gäller.
   */
  setReps?: string[]
  restSec: number
  rpe?: number
  targetKg?: number
  notes?: string
  /**
   * Äldre fält (före v60): PT:ns egen instruktionsvideo. Visas inte längre –
   * alla förinlagda övningar har Coaviras Videoguide / Utförande (exercise-guide.tsx).
   */
  videoUrl?: string
  /** Tillagd av klienten under passet (v32) – extra utöver PT:ns program. */
  extra?: boolean
  /** v58: hur övningen loggas (kopia från övningen när den lades till; saknas = övningens eller styrka). */
  trackingType?: TrackingType
  /** v58: distans per set/intervall/varv i meter (löpning, Hyrox, ergometrar). */
  distanceM?: number
  /** v58: måltempo i sekunder per km (löpning). */
  paceSecPerKm?: number
  /** v58: måltid per set i sekunder (t.ex. 4 × 3 min). */
  durationSec?: number
  /** v58: block/varv – övningar med samma blockId körs i följd, `sets` = antal varv. */
  blockId?: string
}

/**
 * Aktivt träningsschema (v43, client_splits): en split som roterar utan datum.
 * Klienten väljer antal dagar per vecka; "Nästa pass" startar dagen på tur.
 */
export interface ActiveSplit {
  clientId: ID
  name: string
  /** Kort namn i passens namn, t.ex. "PPL: Push". */
  short: string
  /** Splitens nyckel i biblioteket (ppl, upper_lower …) eller "custom". */
  key: string
  /** v52: en dag med rest = true är en vilodag (inga övningar) som kan flyttas fritt i ordningen. */
  days: { name: string; focus: string; exercises: Omit<WorkoutExercise, "id">[]; rest?: boolean }[]
  /** Mål: antal träningsdagar per vecka (1–7). */
  daysPerWeek: number
  /** Index i days för dagen som står på tur. */
  nextDay: number
  /** Passet som senast startades från schemat (öppnas igen tills det är klart). */
  currentWorkoutId?: ID
  updatedAt: ISODateTime
  /** v59: PT:n som tilldelade upplägget (saknas = klientens eget). */
  assignedBy?: ID
}

export interface WorkoutTemplate {
  id: ID
  trainerId: ID
  name: string
  description: string
  exercises: WorkoutExercise[]
}

export interface SetLog {
  workoutExerciseId: ID
  setIndex: number
  kg: number
  reps: number
  done: boolean
  /** v58: löpning/kondition – distans i meter, tid i sekunder, kalorier. */
  distanceM?: number
  durationSec?: number
  calories?: number
}

export type WorkoutStatus = "planned" | "in_progress" | "completed" | "skipped"

/**
 * Ett pass schemalagt för en klient. Övningarna kopieras från mallen
 * (snapshot) så att senare ändringar av mallen inte skriver om historik.
 */
export interface ScheduledWorkout {
  id: ID
  clientId: ID
  /** PT:n som schemalade passet (saknas i äldre sparad data = klientens PT). */
  trainerId?: ID
  /** Klientens eget pass (skapat och loggat utan PT). Räknas aldrig som betalt pass. */
  byClient?: boolean
  /** Bokat kalenderpass som programmet hör till. */
  eventId?: ID
  /** PT:ns klarmarkering: vad som faktiskt gjordes är verifierat av PT:n. */
  verifiedAt?: ISODateTime
  verifiedBy?: ID
  trainerComment?: string
  templateId: ID | null
  name: string
  date: ISODate
  exercises: WorkoutExercise[]
  status: WorkoutStatus
  logs: SetLog[]
  completedAt?: ISODateTime
  /** v81: passets längd i sekunder (tyst passtimer, sparas när passet avslutas). */
  durationSec?: number
  clientComment?: string
}

/**
 * Enhet i kostbyggaren: gram, styck (t.ex. "2 ägg") eller köksmått –
 * deciliter, matsked (15 ml) och tesked (5 ml). Styck och köksmått räknas om
 * till gram (MealItem.grams) med styckvikt respektive densitet.
 */
export type MealUnit = "g" | "st" | "ml" | "dl" | "msk" | "tsk" | "krm"

export const MEAL_UNIT_LABEL: Record<MealUnit, string> = { g: "g", st: "st", ml: "ml", dl: "dl", msk: "msk", tsk: "tsk", krm: "krm" }

export interface MealItem {
  name: string
  /** Total vikt i gram (vid "st": antal × vikt per styck). */
  grams: number
  kcal: number
  protein: number
  carbs: number
  fat: number
  /** Näringsvärden per 100 g – makrona räknas alltid fram ur dessa. */
  per100?: Per100
  unit?: MealUnit
  /** Antal i vald enhet när unit ≠ "g" (styck, ml, dl, msk eller tsk). */
  qty?: number
  /** Uppskattad vikt per styck i gram. */
  pieceG?: number
  /** Densitet (gram per milliliter) för köksmått, t.ex. havregryn ≈ 0,35. */
  gPerMl?: number
  /** Originalraden från ett importerat recept, t.ex. "1 cup flour" (före omräkning till metriskt). */
  original?: string
}

/**
 * Sparat recept. PT:ns recept (kostbyggaren) läggs in i klienternas måltider;
 * klientens egna recept (Recept-fliken) loggas direkt. `trainerId` är ägaren –
 * PT:n eller klienten.
 */
export interface Recipe {
  id: ID
  trainerId: ID
  name: string
  notes: string
  items: MealItem[]
  /** Antal portioner som ingredienserna räcker till (standard 1). */
  servings?: number
  /** Träningsmål receptet passar för (klientens recept, v25). */
  goalTypes?: RecipeGoal[]
  /** Originalbild (länk till källan). */
  imageUrl?: string
  /** Var receptet hämtades. */
  sourceUrl?: string
  sourceName?: string
  /** Steg-för-steg-instruktioner. */
  steps?: string[]
  /** Total tillagningstid i minuter. */
  totalMinutes?: number
  /** Makron PER PORTION från källan. Saknas = räknas ur ingredienserna. */
  nutrition?: MacroTotals
  /** Var makrona kommer ifrån: egna ingredienser/egna värden, källan (äldre import) eller uppskattade. */
  macrosSource?: "manual" | "site" | "estimated"
  /** Coaviras färdiga receptbibliotek (v26) – kan inte ändras av användaren. */
  library?: boolean
}

/** Träningsmål för recept (v25). */
export type RecipeGoal = "high_protein" | "weight_loss" | "pre_workout" | "post_workout" | "quick_easy" | "meal_prep"

/** Kalorier och makron (gram). */
export interface MacroTotals {
  kcal: number
  protein: number
  carbs: number
  fat: number
}

/** Måltid i kostdagboken (v25). */
export type MealType = "breakfast" | "lunch" | "dinner" | "snack"

export interface Meal {
  id: ID
  name: string
  time: string // HH:mm
  items: MealItem[]
}

/** Mål i intro-flödet och under Profil → Mål (v30). */
export type GoalKey = "weight_loss" | "muscle_gain" | "recomp" | "strength" | "endurance" | "health" | "bodybuilding"
export type Sex = "female" | "male" | "other"
export type ActivityLevel = "sedentary" | "light" | "moderate" | "very"

/**
 * Klientens mål och kroppsmått (v30). Kalorimålet räknas fram med
 * src/lib/goals/metabolism.ts och sparas som en ögonblicksbild (targets), så
 * att PT:n ser samma siffror som klienten.
 */
export interface GoalProfile {
  clientId: ID
  goals: GoalKey[]
  sex: Sex
  birthYear: number
  heightCm: number
  startWeightKg: number
  currentWeightKg: number
  targetWeightKg?: number
  activity: ActivityLevel
  /** Reglaget: önskad viktförändring per vecka (negativt = nedgång). */
  weeklyChangeKg: number
  /** v89: extra rörelse per dag (kcal) som ingår i energibehovet. Saknas före migrationen. */
  extraBurnKcal?: number
  startedAt: ISODate
  targets: MacroTargets
  updatedAt?: string
}

export interface MacroTargets {
  kcal: number
  protein: number
  carbs: number
  fat: number
}

export interface NutritionPlan {
  id: ID
  trainerId: ID
  clientId: ID
  name: string
  targets: MacroTargets
  meals: Meal[]
  /**
   * Gäller schemat just nu? Klienten har högst ett aktivt schema. Ett schema
   * från en annan PT än det aktiva är ett förslag tills klienten väljer det.
   * (Saknas i äldre data = aktivt.)
   */
  active?: boolean
}

export interface MealCheck {
  clientId: ID
  date: ISODate
  mealId: ID
}

export interface Message {
  id: ID
  /** Tråd-id = klient-id. Med flera PT:er skiljs trådarna åt med trainerId. */
  threadId: ID
  /** PT:n i tråden (en tråd per PT–klient-par). */
  trainerId?: ID
  senderId: ID
  body: string
  sentAt: ISODateTime
  /** Valfri koppling till ett pass, för feedback på ett genomfört pass. */
  workoutId?: ID
  readAt?: ISODateTime
  attachments?: Attachment[]
}

export type AttachmentKind = "image" | "video" | "pdf" | "file"

/**
 * Fil i chatten. `ref` pekar ut filen: "storage:<bucket>/<sökväg>" i Supabase,
 * eller en blob:/data:-URL i demoläget.
 */
export interface Attachment {
  id: ID
  name: string
  mime: string
  size: number
  kind: AttachmentKind
  ref: string
}

/** Mat utöver kostschemat ("Övrigt / Extra"). Makron är för den ätna mängden. */
export interface FoodEntry {
  id: ID
  clientId: ID
  date: ISODate
  name: string
  kcal: number
  protein: number
  carbs: number
  fat: number
  /** Mängd i gram, eller i ml för drycker (se unit). */
  grams?: number
  unit?: FoodUnit
  barcode?: string
  productId?: ID
  /** Måltid (frukost, lunch, middag, mellanmål) – v25. */
  meal?: MealType
  /** Eget recept som loggats (v25). */
  recipeId?: ID
  /** Recept ur Coaviras bibliotek som loggats (v26). */
  libraryRecipeId?: ID
}

/** Näringsvärden per 100 g. */
export interface Per100 {
  kcal: number
  protein: number
  carbs: number
  fat: number
}

export type FoodProductSource = "library" | "openfoodfacts" | "custom"

/** En vara att välja i kostregistreringen: baslivsmedel, skannad produkt eller egen. */
export interface FoodProduct {
  id: ID
  name: string
  brand?: string
  barcode?: string
  per100: Per100
  /** Vanlig portion i gram eller ml (t.ex. 1 burk = 330 ml, 1 bar = 55 g). */
  servingG?: number
  /** Näringsvärden per 100 g eller per 100 ml (drycker). Standard: g. */
  unit?: FoodUnit
  /** Säljs i Sverige enligt Open Food Facts (rangordnas först i sökningen). */
  soldInSweden?: boolean
  source: FoodProductSource
  imageUrl?: string
}

export type FoodUnit = "g" | "ml"

/** PT:ns eget namn på en övning för en viss klient. */
export interface ExerciseAlias {
  clientId: ID
  exerciseId: ID
  name: string
}

export interface WaterLog {
  clientId: ID
  date: ISODate
  ml: number
}

export type HealthSource = "manual" | "fitbit" | "apple_health" | "google_fit" | "mock"

export interface SleepStages {
  deep: number
  light: number
  rem: number
  awake: number
}

/** En natt, räknad på datumet man vaknar. */
export interface SleepLog {
  clientId: ID
  date: ISODate
  hours: number
  /** Egen skattning 1–5. */
  quality?: number
  /** 0–100 från wearable (eller beräknad). */
  sleepScore?: number
  /** Minuter per sömnsteg. */
  stages?: SleepStages
  source: HealthSource
}

export type WearableProvider = "fitbit" | "apple_health" | "google_fit"

/** Källor för sömn. */
export type SleepProvider = WearableProvider

/** Var en aktivitet kommer ifrån (v32). */
export type ActivitySource = "apple_health" | "google_fit" | "manual"

/** Ett konditions-/aktivitetspass från Apple Health eller Health Connect (v32). */
export interface ActivityLog {
  id: ID
  clientId: ID
  source: ActivitySource
  externalId: string
  /** Sporttyp från källan, t.ex. "Run", "Ride", "running". */
  sport: string
  name: string
  startedAt: ISODateTime
  date: ISODate
  durationSec: number
  distanceM?: number
  kcal?: number
  /** Kalorier uppskattade (MET × vikt × tid) när källan saknar dem. */
  kcalEstimated?: boolean
}

/** Dagens totala aktiva energi från telefonens hälsodata (HealthKit / Health Connect). */
export interface ActivityDay {
  clientId: ID
  date: ISODate
  source: "apple_health" | "google_fit"
  activeKcal: number
  activeMinutes?: number
  steps?: number
}

export interface WearableConnection {
  provider: WearableProvider
  status: "active" | "error" | "revoked"
  connectedAt: ISODateTime
  lastSyncedAt?: ISODateTime
  lastError?: string
}

// ============================================================== kalender ===

/**
 * pending = preliminärt (väntar på svar, se `awaiting`), confirmed = bekräftat,
 * completed = genomfört, cancelled = avbokat/nekat.
 */
export type EventStatus = "pending" | "confirmed" | "cancelled" | "completed"
/** session = pass (med eller utan klient), block = PT:n är upptagen (lunch, semester …). */
export type EventKind = "session" | "block"
export type SessionMode = "onsite" | "remote"

export const EVENT_STATUS_LABEL: Record<EventStatus, string> = {
  pending: "Väntar på bekräftelse",
  confirmed: "Bekräftat",
  completed: "Genomfört",
  cancelled: "Avbokat",
}
export const SESSION_MODE_LABEL: Record<SessionMode, string> = { onsite: "På plats", remote: "Distans" }

export interface CalendarEvent {
  id: ID
  trainerId: ID
  clientId?: ID
  kind: EventKind
  status: EventStatus
  title: string
  start: ISODateTime
  end: ISODateTime
  mode: SessionMode
  location?: string
  notes?: string
  /** Kopplat träningspass (klientens schemalagda pass). */
  workoutId?: ID
  createdBy?: ID
  cancelledBy?: ID
  /** Preliminära pass: vem som ska svara. Den som flyttar ett pass lämnar över till motparten. */
  awaiting?: EventParty
  /** Tiden före senaste flytt (för "flyttat från …"). */
  previousStart?: ISODateTime
  previousEnd?: ISODateTime
}

export type EventParty = "trainer" | "client"

/** Preliminära pass utan låsning: kan flyttas med dra-och-släpp. Bekräftade pass är låsta. */
export const isMovable = (e: CalendarEvent) => e.kind === "session" && e.status === "pending" && Boolean(e.clientId)

/**
 * Tillgänglighet: en regel för en veckodag (1 = måndag … 7 = söndag) eller ett
 * datum. Datumregler ersätter veckoreglerna den dagen. Tider i PT:ns lokala tid.
 */
export interface AvailabilityRule {
  id: ID
  trainerId: ID
  weekday?: number
  date?: ISODate
  start: string // HH:MM
  end: string // HH:MM
  slotMinutes: number
}

/** En bokningsbar tid. */
export interface Slot {
  start: ISODateTime
  end: ISODateTime
}

export type UserRole = "client" | "trainer"

/** Inloggad användare. */
export interface Me {
  id: ID
  role: UserRole
  name: string
  email?: string
  /**
   * Intro-flödet (v31) klart? false = användaren skickas till intro-flödet.
   * undefined = okänt (demoläget eller databasen före v31) – ingen spärr.
   */
  onboardingCompleted?: boolean
}

/** v58: språk i appen. */
export type Locale = "sv" | "en" | "es" | "fr" | "de"
/** v58: träningsintressen vid registreringen (profiles.training_interests). */
export type TrainingInterest = "strength" | "running" | "hyrox" | "hybrid" | "health"
/** v58: den inloggades egna val (profiles.preferred_language, training_interests). */
export interface Preferences {
  language?: Locale
  trainingInterests?: TrainingInterest[]
}

export interface AppData {
  trainers: Trainer[]
  clients: Client[]
  exercises: Exercise[]
  templates: WorkoutTemplate[]
  workouts: ScheduledWorkout[]
  nutritionPlans: NutritionPlan[]
  mealChecks: MealCheck[]
  messages: Message[]
  /** Kalendern: bokningar, egna pass och blockeringar. */
  events: CalendarEvent[]
  availabilityRules: AvailabilityRule[]
  foodEntries: FoodEntry[]
  waterLogs: WaterLog[]
  sleepLogs: SleepLog[]
  wearables: WearableConnection[]
  /** Aktiviteter (v32): Apple Health, Health Connect. Klientens egna, eller PT:ns klienters. */
  activities: ActivityLog[]
  /** Dagssummor av aktiv energi från telefonen (v32). */
  activityDays: ActivityDay[]
  exerciseAliases: ExerciseAlias[]
  /** Klientens egna produkter (och produkter den skannat). */
  customFoods: FoodProduct[]
  /** Inloggad användares aviseringar (i demoläget alla användares, filtreras på userId). */
  notifications: AppNotification[]
  /** PT-erbjudanden: egna (PT) eller aktiva från publicerade PT:er (klient). */
  offers: TrainerOffer[]
  /** PT:ernas tjänstemenyer (pass, paket, kost). */
  services: TrainerService[]
  /** Köp: klientens egna, eller PT:ns klienters. */
  purchases: Purchase[]
  /** PT:ns egna recept. */
  recipes: Recipe[]
  /** Stjärnmarkerade recept (id:n) för inloggad användare. */
  favoriteRecipes: ID[]
  /** Mål och kroppsmått (v30): klientens egna, eller PT:ns klienters. */
  goalProfiles: GoalProfile[]
  /** Aktiva träningsscheman (v43): klientens eget, eller PT:ns klienters. */
  activeSplits: ActiveSplit[]
  /** PT–klient-relationer (klient: alla egna; PT: egna klienter). */
  relationships: CoachingRelationship[]
  /** Loggade mätpunkter för intressena (Framsteg). */
  progressEntries: ProgressEntry[]
  /** Klientens varukorg (tjänster från en eller flera PT:er). Tom för PT:er. */
  cart: CartItem[]
  /** v58: språk och träningsintressen för den inloggade (saknas = välj automatiskt). */
  preferences?: Preferences
  /** Kod och Coavira Plus per användare (Supabase: bara den inloggades eget konto). */
  accounts: Record<ID, Account>
  /** Inbjudningar där jag bjudit in eller blivit inbjuden. */
  referrals: Referral[]
  /** PT:ns koder till befintliga klienter (PT: egna; demo: alla). */
  ptInvites: PtInvite[]
}

/** Inloggad användares kod och Coavira Plus (my_account() i databasen). */
export interface Account {
  referralCode: string
  /** Plus till och med (ISO). */
  plusUntil?: string
  /** Plus utan slutdatum (t.ex. personal eller partner). */
  plusLifetime: boolean
  createdAt?: string
  /** Kan fortfarande lösa in en inbjudningskod (nytt konto, ingen kod använd). */
  canRedeem: boolean
  /** Plus köpt i appen (App Store-prenumeration): förnyas den automatiskt? */
  storePlusRenews?: boolean
  /** Prenumerationens produkt, t.ex. coavira_plus_monthly. */
  storePlusProduct?: string
}

export type ReferralType = "CLIENT_PLUS" | "PT_BOOST"
export type ReferralStatus = "PENDING" | "COMPLETED"

export interface Referral {
  id: ID
  referrerId: ID
  referredId: ID
  type: ReferralType
  status: ReferralStatus
  /** false = inbjudaren hade redan fått max antal belöningar det året. */
  referrerRewarded: boolean
  createdAt: string
  completedAt?: string
}

/** En tjänst i klientens varukorg. Sparas i databasen (cart_items) för påminnelser. */
export interface CartItem {
  clientId: ID
  serviceId: ID
  trainerId: ID
  addedAt: string
  /** Antal (bara enstaka pass, 1–20). Saknas = 1. */
  quantity?: number
}

// ================================================================ tjänster ===

/**
 * single = enstaka pass, package = träningsprogram med ett fast antal pass,
 * nutrition = ren kostcoaching, full = helhetspaket (träning + kost).
 */
export type ServiceKind = "single" | "package" | "nutrition" | "full"

export const SERVICE_KIND_LABEL: Record<ServiceKind, string> = {
  single: "Enstaka pass",
  package: "Träningsprogram",
  nutrition: "Kostcoaching",
  full: "Helhetspaket (träning + kost)",
}

export interface TrainerService {
  id: ID
  trainerId: ID
  kind: ServiceKind
  title: string
  description: string
  /** Antal pass som ingår (0 för ren kostcoaching). */
  sessions: number
  includesNutrition: boolean
  durationWeeks?: number
  priceSek: number
  active: boolean
  /** v75: friskvårdspaket – badge "Godkänt för friskvård", kvitto och Coavira+ under paketets längd. */
  isWellnessPackage?: boolean
}

export type PurchaseStatus = "pending" | "paid" | "cancelled" | "refunded"

/** Ett köp av en tjänst (ögonblicksbild av tjänsten vid köpet). */
export interface Purchase {
  id: ID
  checkoutId: ID
  clientId: ID
  trainerId: ID
  serviceId?: ID
  /** "legacy" = pass från innan betalning fanns i appen. */
  kind: ServiceKind | "legacy"
  title: string
  sessions: number
  includesNutrition: boolean
  /** Totalpris för raden (antal × styckpris). */
  priceSek: number
  /** Antal (bara enstaka pass kan vara fler än 1). Saknas i äldre data = 1. */
  quantity?: number
  status: PurchaseStatus
  createdAt: ISODateTime
  paidAt?: ISODateTime
}

// ============================================================ aviseringar ===

export type NotificationKind =
  | "booking_requested"
  | "booking_proposed"
  | "booking_confirmed"
  | "booking_declined"
  | "event_cancelled"
  | "event_rescheduled"
  | "reschedule_accepted"

export interface AppNotification {
  id: ID
  /** Mottagare. */
  userId: ID
  actorId?: ID
  actorName?: string
  kind: NotificationKind
  eventId?: ID
  title?: string
  start?: ISODateTime
  end?: ISODateTime
  previousStart?: ISODateTime
  previousEnd?: ISODateTime
  createdAt: ISODateTime
  readAt?: ISODateTime
}

// ========================================================= erbjudanden ===

export interface TrainerOffer {
  id: ID
  trainerId: ID
  /** En av PT:ns specialiteter; matchas mot klientens intressen. */
  category: Specialty
  title: string
  description: string
  priceSek?: number
  discountPercent?: number
  validUntil?: ISODate
  active: boolean
  createdAt: ISODateTime
}
