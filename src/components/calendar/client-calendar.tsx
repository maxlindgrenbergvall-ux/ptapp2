"use client"

import { PassLink } from "@/components/workouts/pass-link"
import {
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Dumbbell,
  GripVertical,
  Hourglass,
  MapPin,
  MessageCircle,
  Play,
  Timer,
  Video,
  XCircle,
} from "lucide-react"
import Link from "next/link"
import * as React from "react"
import { toast } from "sonner"

import { CalendarSyncButton } from "@/components/calendar/calendar-sync-dialog"
import { OwnWorkoutDialog } from "@/components/client/own-workout-dialog"
import { DeviceCalendarToggle, useDeviceCalendarStatus, useDeviceEvents } from "@/components/calendar/device-calendar"
import { busyOnDay, busyRange, type BusyEvent } from "@/lib/native/device-calendar"
import { WorkoutHistoryDialog } from "@/components/workouts/workout-history-dialog"
import { MoveWorkoutButton, useMoveWorkout } from "@/components/workouts/move-workout"
import { canMove } from "@/lib/workout-move"
import { DndContext, MouseSensor, pointerWithin, TouchSensor, useDraggable, useDroppable, useSensor, useSensors } from "@dnd-kit/core"
import { ProposeTimeDialog } from "@/components/calendar/propose-time-dialog"
import { PersonAvatar } from "@/components/common"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { confirmDialog } from "@/components/ui/confirm"
import {
  addDays,
  formatDayLong,
  formatDayShort,
  formatMonth,
  formatTimeRange,
  isoWeek,
  localISODate,
  sameDay,
  startOfDay,
  startOfWeek,
  WEEKDAY_SHORT,
} from "@/lib/calendar/time"
import { exerciseName } from "@/lib/data/selectors"
import { useAppData } from "@/lib/data/store"
import { parseISODate } from "@/lib/date"
import { cn } from "@/lib/utils"
import { SECTION_LABEL, sectionOf } from "@/lib/workout-rules"
import { SESSION_MODE_LABEL, type CalendarEvent, type ScheduledWorkout } from "@/types/domain"
import { firstName } from "@/lib/names"
import { sessionBalance } from "@/lib/services/balance"
import { repsLabel } from "@/lib/exercises/draft"

const HUB =
  "flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-xl border border-border/70 bg-card px-2 text-xs font-medium shadow-card transition-[background-color,scale] active:scale-[0.97] hover:bg-muted/60"

type Entry = { kind: "event"; at: Date; event: CalendarEvent } | { kind: "workout"; at: Date; workout: ScheduledWorkout }
type View = "week" | "list"

/**
 * Klientens kalender, byggd för mobilen:
 *  - Vecka (standard): veckoslider överst (svep eller pilar), och under den
 *    bara den valda dagens pass. Ingen lång lista att scrolla igenom.
 *  - Lista: alla kommande pass i ordning, för den som vill se allt.
 * Väntande tider och nya förslag från PT:n syns som en kort rad överst.
 */
export function ClientCalendar() {
  const { data, me } = useAppData()
  const client = data.clients.find((c) => c.id === me.id)
  const trainer = client?.trainerId ? data.trainers.find((t) => t.id === client.trainerId) : undefined
  const now = new Date()
  const today = startOfDay(now)
  const [view, setView] = React.useState<View>("week")
  const [selected, setSelected] = React.useState<Date>(today)
  const [showPast, setShowPast] = React.useState(false)
  const [proposeFor, setProposeFor] = React.useState<CalendarEvent | null>(null)

  const events = data.events.filter((e) => e.clientId === me.id)
  const active = events.filter((e) => e.status === "pending" || e.status === "confirmed" || e.status === "completed")
  const upcomingEvents = events.filter((e) => new Date(e.end) >= now && (e.status === "pending" || e.status === "confirmed"))
  const pending = upcomingEvents.filter((e) => e.status === "pending" && e.awaiting !== "client")
  const needsAnswer = upcomingEvents.filter((e) => e.status === "pending" && e.awaiting === "client")
  const linked = new Set(events.filter((e) => e.workoutId && e.status !== "cancelled").map((e) => e.workoutId))
  // v52: även avklarade pass visas i kalendern – med grön bock, och ett tryck öppnar historiken.
  const plannedAll = data.workouts.filter(
    (w) => w.clientId === me.id && !linked.has(w.id) && (w.status === "planned" || w.status === "in_progress" || w.status === "completed")
  )
  const [historyId, setHistoryId] = React.useState<string | null>(null)
  // v56: dra ett eget pass till en dag i veckoraden. Musen: några pixlar; touch: håll in en kort stund (annars scrollar man).
  const dndSensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }))
  const moveTo = useMoveWorkout()

  // Allt som hör till kalendern (för veckoslidern och dagsvyn).
  const entries: Entry[] = [
    ...active.map((event) => ({ kind: "event" as const, at: new Date(event.start), event })),
    ...plannedAll.map((workout) => ({ kind: "workout" as const, at: parseISODate(workout.date), workout })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime())
  const upcoming = entries.filter((e) =>
    e.kind === "event" ? upcomingEvents.includes(e.event) : e.workout.status !== "completed" && parseISODate(e.workout.date) >= today
  )
  const dayEntries = entries.filter((e) => sameDay(e.at, selected))
  // v95: möten ur telefonens kalender (i appen, efter ett tryck) visas som grå "upptaget".
  const weekStart = startOfWeek(selected)
  const deviceCal = useDeviceCalendarStatus()
  const busy = useDeviceEvents(weekStart, addDays(weekStart, 7), deviceCal.on)
  const dayBusy = busy.filter((b) => busyOnDay(b, selected))
  const nextAfter = upcoming.find((e) => startOfDay(e.at) > selected)

  const past = events
    .filter((e) => !upcomingEvents.includes(e))
    .sort((a, b) => b.start.localeCompare(a.start))
    .slice(0, 20)

  const jumpTo = (d: Date) => {
    setView("week")
    setSelected(startOfDay(d))
  }

  // Gruppera per dag (listvyn).
  const groups = new Map<string, Entry[]>()
  for (const e of upcoming) {
    const key = localISODate(e.at)
    groups.set(key, [...(groups.get(key) ?? []), e])
  }
  const activeSplit = data.activeSplits.find((sp) => sp.clientId === me.id)
  const bookHref = trainer ? `/klient/hitta/${trainer.id}` : "/klient/hitta"

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold tracking-tight">Mina pass</h1>
        <div className="flex items-center gap-1.5">
          <CalendarSyncButton className="h-8" />
          <Button asChild size="sm" className="h-8">
            <Link href={bookHref}>
              <CalendarPlus /> Boka
            </Link>
          </Button>
        </div>
      </div>

      {/* v96: träningens hem – upplägget, Hyrox-klockan och eget pass ett tryck bort härifrån. */}
      <nav aria-label="Träning" className="grid grid-cols-3 gap-1.5" data-testid="training-hub">
        <Link href="/klient/schema" className={HUB} data-testid="hub-plan">
          <CalendarRange className="size-4 text-primary" aria-hidden />
          <span className="truncate">{activeSplit ? activeSplit.short || "Upplägg" : "Upplägg"}</span>
        </Link>
        <Link href="/klient/hyrox" className={HUB} data-testid="hub-hyrox">
          <Timer className="size-4 text-primary" aria-hidden />
          <span className="truncate">Hyrox-tid</span>
        </Link>
        <OwnWorkoutDialog label="Eget pass" className={cn(HUB, "w-auto font-medium [&_svg]:text-primary")} />
      </nav>

      {(needsAnswer.length > 0 || pending.length > 0) && (
        <div className="space-y-1.5">
          {needsAnswer.length > 0 && (
            <button
              type="button"
              onClick={() => jumpTo(new Date(needsAnswer[0].start))}
              className="flex w-full items-center gap-2.5 rounded-xl border border-warning bg-warning/25 px-3 py-2.5 text-left text-sm transition-colors active:bg-warning/35"
            >
              <CalendarClock className="size-4 shrink-0 text-warning" />
              <span className="min-w-0 flex-1">
                {firstName(trainer?.name, "Din PT")} har föreslagit {needsAnswer.length === 1 ? "en ny tid" : `${needsAnswer.length} nya tider`}.{" "}
                <span className="font-medium">Acceptera eller föreslå en annan tid.</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </button>
          )}
          {pending.length > 0 && (
            <p role="status" className="flex items-center gap-2 px-1 text-xs text-muted-foreground">
              <Hourglass className="size-3.5 shrink-0 text-warning" />
              {pending.length === 1 ? "1 förfrågan väntar" : `${pending.length} förfrågningar väntar`} på bekräftelse från {firstName(trainer?.name, "PT:n")}.
            </p>
          )}
        </div>
      )}

      {/* v94: som kalendern på landningssidan – en panel med "Den här veckan", vecka/lista som
          pill-växel, veckorutnät med pass-brickor och passgränsen bredvid. */}
      <div className="rounded-3xl border border-border/70 bg-card p-3 shadow-card sm:p-4" data-testid="cal-panel">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <CalendarDays className="size-4 text-primary" aria-hidden />
          {view === "week" ? (sameDay(startOfWeek(selected), startOfWeek(now)) ? "Den här veckan" : `Vecka ${isoWeek(selected)}`) : "Kommande pass"}
        </p>
        <div role="tablist" aria-label="Visa" className="flex rounded-full bg-muted p-0.5 text-xs font-medium">
          {(
            [
              ["week", "Vecka"],
              ["list", "Lista"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cn("min-h-8 rounded-full px-3 transition-colors", view === v ? "bg-background text-foreground shadow-sm" : "text-muted-foreground")}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {view === "week" ? (
        <DndContext
          sensors={dndSensors}
          // v59: dagen under fingret/pekaren gäller – kortet är bredare än dagknapparna och täcker flera.
          collisionDetection={pointerWithin}
          onDragStart={() => navigator.vibrate?.(10)}
          onDragEnd={({ active, over }) => {
            const id = String(active.id).replace(/^w:/, "")
            const date = over ? String(over.id).replace(/^day:/, "") : null
            const workout = data.workouts.find((w) => w.id === id)
            if (!workout || !date || date === workout.date) return
            if (moveTo(workout, date)) setSelected(startOfDay(parseISODate(date)))
          }}
        >
          <WeekSlider selected={selected} onSelect={setSelected} entries={entries} busy={busy} />
          <DeviceCalendarToggle status={deviceCal} />
          <section
            key={localISODate(selected)}
            aria-label={formatDayLong(selected)}
            className="mt-4 animate-in fade-in-0 slide-in-from-bottom-1 space-y-2 border-t border-border/60 pt-3 duration-200 motion-reduce:animate-none"
          >
            <h2 className="text-sm font-semibold text-muted-foreground">
              {sameDay(selected, now) ? `Idag · ${formatDayLong(selected)}` : sameDay(selected, addDays(now, 1)) ? `Imorgon · ${formatDayLong(selected)}` : formatDayLong(selected)}
            </h2>
            {dayBusy.length > 0 && <BusyList events={dayBusy} day={selected} />}
            {dayEntries.length === 0 ? (
              <div className="space-y-3 rounded-2xl border border-dashed p-5 text-center text-sm text-muted-foreground">
                <p>Inga pass den här dagen.</p>
                {nextAfter ? (
                  <Button variant="secondary" size="sm" onClick={() => jumpTo(nextAfter.at)}>
                    Nästa: {formatDayShort(nextAfter.at)}
                    {nextAfter.kind === "event" ? ` ${formatTimeRange(nextAfter.at, new Date(nextAfter.event.end)).split("–")[0]}` : ""}
                    <ChevronRight />
                  </Button>
                ) : (
                  <Link href={bookHref} className="font-medium text-primary underline-offset-4 hover:underline">
                    Boka en tid
                  </Link>
                )}
              </div>
            ) : (
              <ul className="space-y-2">
                {dayEntries.map((e) =>
                  e.kind === "event" ? (
                    <EventCard key={e.event.id} event={e.event} onPropose={setProposeFor} />
                  ) : (
                    <PlannedCard key={e.workout.id} workout={e.workout} onHistory={setHistoryId} draggable />
                  )
                )}
              </ul>
            )}
          </section>
        </DndContext>
      ) : upcoming.length === 0 ? (
        <div className="mt-3 rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          Inga kommande pass.{" "}
          <Link href={bookHref} className="font-medium text-primary underline-offset-4 hover:underline">
            Boka en tid
          </Link>
        </div>
      ) : (
        <div className="mt-3 space-y-5">
          {[...groups.entries()].map(([day, list]) => (
            <section key={day} className="space-y-2" aria-label={formatDayLong(parseISODate(day))}>
              <h2 className="text-sm font-semibold text-muted-foreground">
                {sameDay(parseISODate(day), now) ? "Idag" : sameDay(parseISODate(day), addDays(now, 1)) ? "Imorgon" : formatDayLong(parseISODate(day))}
              </h2>
              <ul className="space-y-2">
                {list.map((e) =>
                  e.kind === "event" ? (
                    <EventCard key={e.event.id} event={e.event} onPropose={setProposeFor} />
                  ) : (
                    <PlannedCard key={e.workout.id} workout={e.workout} onHistory={setHistoryId} />
                  )
                )}
              </ul>
            </section>
          ))}
        </div>
      )}

      </div>

      {trainer && <SessionLimit trainerId={trainer.id} clientId={me.id} bookHref={bookHref} />}

      {past.length > 0 && (
        <section className="space-y-2 border-t pt-4">
          <button type="button" onClick={() => setShowPast((s) => !s)} className="flex w-full items-center justify-between text-sm font-semibold" aria-expanded={showPast}>
            Tidigare och avbokade
            <ChevronRight className={cn("size-4 transition-transform", showPast && "rotate-90")} />
          </button>
          {showPast && (
            <ul className="space-y-2">
              {past.map((e) => (
                <EventCard key={e.id} event={e} onPropose={setProposeFor} />
              ))}
            </ul>
          )}
        </section>
      )}

      <ProposeTimeDialog event={proposeFor} onOpenChange={(o) => !o && setProposeFor(null)} />
      <WorkoutHistoryDialog workoutId={historyId} onOpenChange={(o) => !o && setHistoryId(null)} href={(id) => `/klient/pass/${id}`} />
    </div>
  )
}

/** Tid "07:00" för ett kalenderpass. */
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`
type Tone = "planned" | "pending" | "confirmed" | "done"
const toneOf = (e: Entry): Tone =>
  e.kind === "workout" ? (e.workout.status === "completed" ? "done" : "planned") : e.event.status === "completed" ? "done" : e.event.status === "pending" ? "pending" : "confirmed"

/** v95: dagens händelser ur din egen kalender – grå, bara att läsa. */
function BusyList({ events, day }: { events: BusyEvent[]; day: Date }) {
  return (
    <ul className="space-y-1.5" aria-label="Din kalender" data-testid="device-cal-day">
      {events.map((b, i) => {
        const { start, end } = busyRange(b)
        const time = b.allDay ? "Heldag" : sameDay(start, day) ? formatTimeRange(start, end) : `${formatDayShort(start)} – ${formatTimeRange(start, end).split("–")[1] ?? ""}`
        return (
          <li key={`${b.start}-${i}`} className="flex items-center gap-3 rounded-xl border border-dashed bg-muted/40 px-3 py-2 text-sm text-muted-foreground" data-testid="device-cal-event">
            <CalendarDays className="size-4 shrink-0" aria-hidden />
            <span className="w-[5.5rem] shrink-0 text-xs tabular">{time}</span>
            <span className="min-w-0 flex-1 truncate text-foreground/80">{b.title || "Upptagen"}</span>
          </li>
        )
      })}
    </ul>
  )
}

/**
 * Veckan som på landningssidan (v94): dagknappar överst (svep eller pilar byter
 * vecka, ett pass kan dras till en dag) och under dem ett rutnät med en rad per
 * starttid. Bokade pass är limegröna brickor, väntande har streckad gul kant,
 * egna pass utan tid ligger på raden "Eget". Ett tryck på en bricka väljer dagen.
 */
function WeekSlider({ selected, onSelect, entries, busy = [] }: { selected: Date; onSelect: (d: Date) => void; entries: Entry[]; busy?: BusyEvent[] }) {
  const monday = startOfWeek(selected)
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i))
  const today = startOfDay(new Date())
  const [dir, setDir] = React.useState<1 | -1>(1)
  const touch = React.useRef<{ x: number; y: number } | null>(null)

  const step = (delta: 1 | -1) => {
    setDir(delta)
    onSelect(addDays(selected, delta * 7))
  }

  const inWeek = entries.filter((e) => e.at >= monday && e.at < addDays(monday, 7))
  const times = [...new Set(inWeek.filter((e) => e.kind === "event").map((e) => hhmm(e.at)))].sort()
  const untimed = inWeek.some((e) => e.kind === "workout")
  const rows: { key: string; label: string; match: (e: Entry) => boolean }[] = [
    ...times.map((t) => ({ key: t, label: t, match: (e: Entry) => e.kind === "event" && hhmm(e.at) === t })),
    ...(untimed ? [{ key: "own", label: "Eget", match: (e: Entry) => e.kind === "workout" }] : []),
  ]

  return (
    <div
      className="mt-3"
      onTouchStart={(e) => (touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY })}
      onTouchEnd={(e) => {
        const t = touch.current
        touch.current = null
        if (!t) return
        const dx = e.changedTouches[0].clientX - t.x
        const dy = e.changedTouches[0].clientY - t.y
        // Tydligt sidledssvep (inte en scroll) byter vecka.
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1)
      }}
    >
      <div className="mb-2 flex items-center gap-1">
        <Button variant="ghost" size="icon-sm" aria-label="Föregående vecka" onClick={() => step(-1)}>
          <ChevronLeft />
        </Button>
        <span className="flex-1 text-center text-xs font-medium text-muted-foreground" aria-live="polite">
          {formatMonth(monday)} · v. {isoWeek(monday)}
        </span>
        {!sameDay(startOfWeek(today), monday) && (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => {
              setDir(today > selected ? 1 : -1)
              onSelect(today)
            }}
          >
            Idag
          </Button>
        )}
        <Button variant="ghost" size="icon-sm" aria-label="Nästa vecka" onClick={() => step(1)}>
          <ChevronRight />
        </Button>
      </div>
      <div
        key={localISODate(monday)}
        className={cn(
          "grid grid-cols-[2.4rem_repeat(7,minmax(0,1fr))] gap-1 animate-in fade-in-0 duration-300 motion-reduce:animate-none sm:gap-1.5",
          dir === 1 ? "slide-in-from-right-6" : "slide-in-from-left-6"
        )}
      >
        <span />
        <ol className="col-span-7 grid grid-cols-7 gap-1 sm:gap-1.5" aria-label={`Vecka ${isoWeek(monday)}`}>
          {days.map((d) => {
            const list = entries.filter((e) => sameDay(e.at, d))
            const tones = [...new Set(list.map(toneOf))]
            const isSel = sameDay(d, selected)
            const isToday = sameDay(d, today)
            return (
              <DropDay key={d.toISOString()} date={localISODate(d)}>
                {(over) => (
                  <button
                    type="button"
                    onClick={() => onSelect(d)}
                    aria-pressed={isSel}
                    // "Mån 14 december …": börjar med det som syns på knappen (WCAG 2.5.3, röststyrning).
                    aria-label={`${formatDayLong(d).replace(/^\S+/, (w) => w.slice(0, 3))}${isToday ? " (idag)" : ""}: ${list.length === 0 ? "inga pass" : `${list.length} pass`}`}
                    data-date={localISODate(d)}
                    className={cn(
                      "flex w-full flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold tracking-wider uppercase transition-[background-color,box-shadow,transform] duration-200",
                      // v56: ett pass dras hit – dagen lyfts och får en ring.
                      over && "scale-105 ring-2 ring-primary ring-offset-2 ring-offset-background",
                      isSel ? "bg-primary text-primary-foreground shadow-sm" : isToday ? "bg-primary/10 text-foreground" : "text-muted-foreground active:bg-muted"
                    )}
                  >
                    <span aria-hidden>{WEEKDAY_SHORT[(d.getDay() + 6) % 7].slice(0, 3)} </span>
                    <span aria-hidden className={cn("text-base leading-tight font-bold tracking-normal normal-case tabular", !isSel && "text-foreground", d < today && !isSel && "opacity-60")}>
                      {d.getDate()}
                    </span>
                    <span aria-hidden className="flex h-2.5 items-center gap-0.5">
                      {tones.includes("done") && (
                        <span className={cn("flex size-2.5 items-center justify-center rounded-full", isSel ? "bg-primary-foreground text-primary" : "bg-primary text-primary-foreground")} data-testid="cal-done">
                          <Check className="size-2" strokeWidth={4} />
                        </span>
                      )}
                    </span>
                  </button>
                )}
              </DropDay>
            )
          })}
        </ol>
        {busy.length > 0 && (
          <>
            <span className="self-center text-[10px] text-muted-foreground" aria-hidden>
              Möten
            </span>
            {days.map((d) => {
              const n = busy.filter((b) => busyOnDay(b, d)).length
              return (
                <button
                  key={d.toISOString()}
                  type="button"
                  tabIndex={-1}
                  aria-hidden
                  onClick={() => onSelect(d)}
                  data-testid={n ? "cal-busy" : undefined}
                  className={cn(
                    "grid h-8 place-items-center rounded-lg text-[11px] font-semibold tabular transition-transform active:scale-95",
                    n ? "bg-muted text-muted-foreground ring-1 ring-border ring-inset" : "border border-dashed border-border/50"
                  )}
                >
                  {n || null}
                </button>
              )
            })}
          </>
        )}
        {rows.length === 0 && busy.length === 0 ? (
          <p className="col-span-8 mt-1 rounded-xl border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">Inga pass den här veckan</p>
        ) : (
          rows.map((row) => (
            <React.Fragment key={row.key}>
              <span className="self-center text-[10px] text-muted-foreground tabular" aria-hidden>
                {row.label}
              </span>
              {days.map((d) => {
                const hits = entries.filter((e) => sameDay(e.at, d) && row.match(e))
                const tone = hits.length ? (["confirmed", "pending", "planned", "done"] as Tone[]).find((t) => hits.some((h) => toneOf(h) === t))! : null
                return (
                  <button
                    key={d.toISOString()}
                    type="button"
                    tabIndex={-1}
                    aria-hidden
                    onClick={() => onSelect(d)}
                    data-testid={tone ? "cal-tile" : undefined}
                    data-tone={tone ?? undefined}
                    className={cn(
                      "grid h-10 place-items-center rounded-lg transition-transform active:scale-95 sm:h-12",
                      tone === "confirmed" && "bg-brand text-brand-foreground",
                      tone === "pending" && "border-2 border-dashed border-warning bg-warning/10 text-warning",
                      tone === "planned" && "bg-primary/15 text-primary ring-1 ring-primary/40 ring-inset",
                      tone === "done" && "bg-primary/30 text-primary-foreground",
                      !tone && "border border-dashed border-border/70 bg-muted/20",
                      sameDay(d, selected) && !tone && "border-primary/40"
                    )}
                  >
                    {tone === "done" ? <Check className="size-3.5 text-primary" strokeWidth={3} /> : tone ? <Dumbbell className="size-3.5" /> : null}
                  </button>
                )
              })}
            </React.Fragment>
          ))
        )}
      </div>
    </div>
  )
}

/** Passgränsen (som på landningssidan): bokade/genomförda pass mot köpta, och Boka. */
function SessionLimit({ trainerId, clientId, bookHref }: { trainerId: string; clientId: string; bookHref: string }) {
  const { data } = useAppData()
  const b = sessionBalance(data, trainerId, clientId)
  if (b.paid <= 0) return null
  const used = Math.min(b.used, b.paid)
  const full = b.remaining <= 0
  return (
    <section className="space-y-3 rounded-3xl border border-border/70 bg-card p-4 shadow-card" data-testid="session-limit">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm font-semibold">Passgräns</p>
        <p className="text-sm text-muted-foreground tabular">
          <span className="text-2xl font-bold text-foreground">{used}</span> av {b.paid} pass bokade
        </p>
      </div>
      {b.paid <= 12 ? (
        <div aria-hidden className="flex gap-1.5">
          {Array.from({ length: b.paid }, (_, i) => (
            <span key={i} className={cn("h-2 flex-1 rounded-full", i < used ? (full ? "bg-warning" : "bg-brand") : "bg-muted")} />
          ))}
        </div>
      ) : (
        <div aria-hidden className="h-2 overflow-hidden rounded-full bg-muted">
          <div className={cn("h-full rounded-full", full ? "bg-warning" : "bg-brand")} style={{ width: `${(used / b.paid) * 100}%` }} />
        </div>
      )}
      <p className="text-xs text-muted-foreground">{full ? "Alla köpta pass är bokade – köp fler för att boka nya tider." : `${b.remaining} pass kvar att boka.`}</p>
      <Button asChild className="h-11 w-full rounded-2xl bg-brand text-brand-foreground hover:bg-brand/90">
        <Link href={bookHref}>
          <CalendarPlus /> {full ? "Köp fler pass" : "Boka nästa pass"}
        </Link>
      </Button>
    </section>
  )
}

function StatusBadge({ event }: { event: CalendarEvent }) {
  switch (event.status) {
    case "pending":
      if (event.awaiting === "client") {
        return (
          <Badge variant="outline" className="gap-1 border-warning bg-warning/30 text-foreground">
            <CalendarClock className="text-warning" /> Ny tid – ditt svar behövs
          </Badge>
        )
      }
      return (
        <Badge variant="outline" className="gap-1 border-warning/60 bg-warning/15 text-foreground">
          <Hourglass className="text-warning" /> Väntar på bekräftelse från PT
        </Badge>
      )
    case "confirmed":
      return (
        <Badge className="gap-1 bg-primary text-primary-foreground">
          <CheckCircle2 /> Bekräftat
        </Badge>
      )
    case "completed":
      return (
        <Badge variant="secondary" className="gap-1">
          <CheckCircle2 /> Genomfört
        </Badge>
      )
    default:
      return (
        <Badge variant="outline" className="gap-1 text-muted-foreground">
          <XCircle /> Avbokat
        </Badge>
      )
  }
}

function EventCard({ event, onPropose }: { event: CalendarEvent; onPropose: (e: CalendarEvent) => void }) {
  const { data, me, actions } = useAppData()
  const trainer = data.trainers.find((t) => t.id === event.trainerId)
  const workout = event.workoutId ? data.workouts.find((w) => w.id === event.workoutId) : undefined
  const start = new Date(event.start)
  const end = new Date(event.end)
  const active = event.status === "pending" || event.status === "confirmed"
  const upcoming = end >= new Date()
  const needsAnswer = event.status === "pending" && event.awaiting === "client" && upcoming
  const first = firstName(trainer?.name, "PT:n")

  return (
    <li
      className={cn(
        "rounded-2xl border border-l-4 bg-card p-4",
        event.status === "pending" && "border-l-warning",
        event.status === "confirmed" && "border-l-primary",
        !active && "border-l-muted-foreground/30 opacity-80"
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className={cn("text-lg font-semibold tabular", event.status === "cancelled" && "line-through")}>{formatTimeRange(start, end)}</div>
          {!upcoming && <div className="text-xs text-muted-foreground">{formatDayLong(start)}</div>}
          <div className="text-sm">{event.title || "PT-pass"}</div>
        </div>
        <StatusBadge event={event} />
      </div>

      {needsAnswer && (
        <div className="mt-3 rounded-xl bg-warning/15 p-3 text-sm">
          <p className="font-medium">
            {event.previousStart ? `${first} har flyttat passet` : `${first} föreslår den här tiden`}
          </p>
          {event.previousStart && event.previousEnd && (
            <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground tabular">
              <span className="line-through">
                {formatDayShort(new Date(event.previousStart))} {formatTimeRange(new Date(event.previousStart), new Date(event.previousEnd))}
              </span>
              <ArrowRight className="size-3" />
              <span className="font-medium text-foreground">
                {formatDayShort(start)} {formatTimeRange(start, end)}
              </span>
            </p>
          )}
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button
              size="sm"
              onClick={() => {
                actions.acceptProposal(event.id)
                toast.success("Tiden är accepterad", { description: `${formatDayShort(start)} ${formatTimeRange(start, end)} med ${first}` })
              }}
            >
              <Check /> Acceptera tiden
            </Button>
            <Button size="sm" variant="outline" onClick={() => onPropose(event)}>
              <CalendarClock /> Föreslå ny tid
            </Button>
          </div>
        </div>
      )}

      <div className="mt-3 space-y-1.5 text-sm">
        {trainer && (
          <div className="flex items-center gap-2">
            <PersonAvatar name={trainer.name} src={trainer.avatarUrl} className="size-6 text-[10px]" />
            {trainer.name}
          </div>
        )}
        <div className="flex items-center gap-2 text-muted-foreground">
          {event.mode === "remote" ? <Video className="size-4" /> : <MapPin className="size-4" />}
          {SESSION_MODE_LABEL[event.mode]}
          {event.location && <span>· {event.location}</span>}
        </div>
        {workout ? (
          <ProgramPreview workoutId={workout.id} upcoming={upcoming && active} />
        ) : (
          active &&
          upcoming && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Dumbbell className="size-3.5" /> {first} har inte lagt in något program för passet än.
            </p>
          )
        )}
        {event.notes && <p className="rounded-lg bg-muted px-3 py-2 text-xs">&quot;{event.notes}&quot;</p>}
        {event.status === "cancelled" && event.cancelledBy && (
          <p className="text-xs text-muted-foreground">{event.cancelledBy === me.id ? "Du avbokade passet." : `${first} avbokade eller nekade tiden.`}</p>
        )}
      </div>

      {active && upcoming && (
        <div className="mt-3 flex flex-wrap gap-2">
          {event.status === "pending" && event.awaiting === "trainer" && (
            <Button size="sm" variant="outline" onClick={() => onPropose(event)}>
              <CalendarClock /> Ändra tid
            </Button>
          )}
          {event.mode === "remote" && event.status === "confirmed" && (
            <Button asChild size="sm" variant="secondary">
              <Link href="/klient/chatt">
                <MessageCircle /> Till chatten
              </Link>
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive hover:text-destructive"
            onClick={async () => {
              const q = needsAnswer
                ? `Tacka nej till tiden? ${first} aviseras.`
                : event.status === "pending"
                  ? "Dra tillbaka bokningsförfrågan?"
                  : `Avboka passet? ${first} aviseras direkt.`
              const label = needsAnswer ? "Tacka nej" : event.status === "pending" ? "Dra tillbaka" : "Avboka"
              if (!(await confirmDialog({ title: q, confirmLabel: label, cancelLabel: "Behåll", destructive: true }))) return
              actions.setEventStatus(event.id, "cancelled")
              toast(needsAnswer ? "Du tackade nej" : event.status === "pending" ? "Förfrågan återkallad" : "Passet är avbokat")
            }}
          >
            {needsAnswer ? "Tacka nej" : event.status === "pending" ? "Dra tillbaka" : "Avboka"}
          </Button>
        </div>
      )}
    </li>
  )
}

function PlannedCard({ workout, onHistory, draggable = false }: { workout: ScheduledWorkout; onHistory: (id: string) => void; draggable?: boolean }) {
  if (workout.status === "completed") {
    const sets = workout.logs.filter((l) => l.done).length
    return (
      <li>
        <button
          type="button"
          onClick={() => onHistory(workout.id)}
          className="flex w-full items-center gap-3 rounded-2xl border border-l-4 border-l-primary bg-card p-4 text-left transition-[background-color,transform] duration-200 hover:bg-primary/5 active:scale-[0.99]"
          data-testid="cal-completed"
          aria-label={`${workout.name}, genomfört. Visa historik`}
        >
          <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Check className="size-4" strokeWidth={3} aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium">{workout.name}</span>
            <span className="block text-xs text-muted-foreground">Genomfört · {sets} set · tryck för historik</span>
          </span>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </li>
    )
  }
  return <DraggablePlanned workout={workout} draggable={draggable} />
}

/**
 * Planerat eget pass i veckovyn (v56): dra i handtaget till en dag i
 * veckoraden ovanför (eller tryck på Flytta) – passet flyttas direkt.
 */
function DraggablePlanned({ workout, draggable }: { workout: ScheduledWorkout; draggable: boolean }) {
  const movable = draggable && canMove(workout)
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, isDragging } = useDraggable({ id: `w:${workout.id}`, disabled: !movable })
  return (
    <li
      ref={setNodeRef}
      style={{ transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined }}
      className={cn(
        "flex items-center gap-3 rounded-2xl border border-l-4 border-l-chart-1 bg-card p-4 transition-[box-shadow,scale] duration-200",
        isDragging && "relative z-30 scale-[1.02] shadow-float ring-2 ring-primary/40"
      )}
      data-testid="planned-card"
      data-workout={workout.id}
    >
      {movable ? (
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={`Dra ${workout.name} till en annan dag`}
          className="-ml-1 flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-muted-foreground hover:bg-muted active:cursor-grabbing"
          data-testid="drag-workout"
        >
          <GripVertical className="size-4" />
        </button>
      ) : (
        <Dumbbell className="size-5 shrink-0 text-chart-1" />
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">{workout.name}</div>
        <div className="text-xs text-muted-foreground">Planerat träningspass · på egen hand</div>
      </div>
      <MoveWorkoutButton workout={workout} />
      {sameDay(parseISODate(workout.date), new Date()) && (
        <Button asChild size="sm">
          <PassLink id={workout.id}>
            <Play /> Starta
          </PassLink>
        </Button>
      )}
    </li>
  )
}

/** En dag i veckoraden som tar emot ett draget pass. */
function DropDay({ date, children }: { date: string; children: (over: boolean) => React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `day:${date}` })
  return <li ref={setNodeRef}>{children(isOver)}</li>
}

/**
 * Förhandsvisning av programmet för ett bokat pass: övningarna syns direkt i
 * kalendern och hela passet kan öppnas (i förhandsvisningsläge) före passdagen.
 */
function ProgramPreview({ workoutId, upcoming }: { workoutId: string; upcoming: boolean }) {
  const { data, me } = useAppData()
  const [history, setHistory] = React.useState(false)
  const workout = data.workouts.find((w) => w.id === workoutId)
  if (!workout) return null
  const done = workout.status === "completed"
  return (
    <div className="space-y-2 rounded-xl border bg-muted/40 p-3" data-testid="program-preview">
      <p className="flex items-center gap-2 font-medium">
        {done ? (
          <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground" data-testid="program-done">
            <Check className="size-3" strokeWidth={3.5} aria-hidden />
          </span>
        ) : (
          <Dumbbell className="size-4 text-primary" />
        )}{" "}
        {workout.name}
        <span className="ml-auto text-xs font-normal text-muted-foreground">{workout.exercises.length} övningar</span>
      </p>
      <ol className="space-y-0.5 text-xs text-muted-foreground">
        {workout.exercises.slice(0, 6).map((e, i) => (
          <li key={e.id} className="flex justify-between gap-2">
            <span className="truncate">
              {i + 1}. {exerciseName(data, e.exerciseId, me.id)}
              {sectionOf(e) !== "main" && <span className="ml-1 text-[10px] uppercase">· {SECTION_LABEL[sectionOf(e)]}</span>}
            </span>
            <span className="shrink-0 tabular">
              {e.sets} × {repsLabel(e)}
              {e.targetKg ? ` · ${e.targetKg} kg` : ""}
            </span>
          </li>
        ))}
        {workout.exercises.length > 6 && <li>+ {workout.exercises.length - 6} till</li>}
      </ol>
      {done ? (
        <>
          <Button size="sm" variant="secondary" className="w-full" onClick={() => setHistory(true)} data-testid="program-history">
            Visa historik
          </Button>
          <WorkoutHistoryDialog workoutId={history ? workout.id : null} onOpenChange={setHistory} href={(id) => `/klient/pass/${id}`} />
        </>
      ) : (
        <Button asChild size="sm" variant={upcoming ? "outline" : "secondary"} className="w-full">
          <PassLink id={workout.id}>{upcoming ? "Förhandsgranska passet" : "Öppna passet"}</PassLink>
        </Button>
      )}
    </div>
  )
}
