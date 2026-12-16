"use client"

import { CalendarCheck2, ChevronDown, Link2, Loader2, Unlink } from "lucide-react"
import * as React from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { confirmDialog } from "@/components/ui/confirm"
import { Input } from "@/components/ui/input"
import { maskCalendarUrl, normalizeCalendarUrl, PROVIDER_LABEL, providerOf, type BusyEvent } from "@/lib/calendar/external"
import { useAppData } from "@/lib/data/store"
import { getSupabase } from "@/lib/supabase/client"
import { cn } from "@/lib/utils"

/**
 * v95: din vanliga kalender (Google, Outlook, iCloud) i appen via en hemlig
 * iCal-adress – ingen Google- eller Apple-inloggning behövs. Adressen sparas i
 * external_calendars (bara ägaren kan läsa den) eller, i demoläget, i
 * webbläsaren. Servern hämtar kalendern: /api/calendar/external.
 */
const DEMO_KEY = "coavira:extcal:v1"
const CHANGED = "coavira:extcal"

type Source = { status: "loading" } | { status: "none" } | { status: "connected"; url: string }

function readDemo(): string | null {
  try {
    return (JSON.parse(localStorage.getItem(DEMO_KEY) ?? "null") as { url?: string } | null)?.url ?? null
  } catch {
    return null
  }
}

/** Den sparade kalenderadressen (läses om när den ändras i dialogen). */
export function useExternalSource() {
  const { mode, me } = useAppData()
  const [source, setSource] = React.useState<Source>({ status: "loading" })
  const load = React.useCallback(async () => {
    if (mode !== "supabase") {
      const url = readDemo()
      setSource(url ? { status: "connected", url } : { status: "none" })
      return
    }
    const { data } = await getSupabase().from("external_calendars").select("url").eq("user_id", me.id).maybeSingle()
    setSource(data?.url ? { status: "connected", url: data.url as string } : { status: "none" })
  }, [mode, me.id])
  React.useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- läser localStorage/Supabase efter hydreringen
    void load()
    const on = () => void load()
    window.addEventListener(CHANGED, on)
    return () => window.removeEventListener(CHANGED, on)
  }, [load])

  const save = async (url: string) => {
    if (mode !== "supabase") localStorage.setItem(DEMO_KEY, JSON.stringify({ url }))
    else {
      const { error } = await getSupabase().from("external_calendars").upsert({ user_id: me.id, url, updated_at: new Date().toISOString() })
      if (error) throw new Error("Kalendern kunde inte sparas")
    }
    window.dispatchEvent(new Event(CHANGED))
  }
  const remove = async () => {
    if (mode !== "supabase") localStorage.removeItem(DEMO_KEY)
    else await getSupabase().from("external_calendars").delete().eq("user_id", me.id)
    window.dispatchEvent(new Event(CHANGED))
  }
  return { source, save, remove, demo: mode !== "supabase" }
}

async function fetchBusy(from: Date, to: Date, url?: string): Promise<{ connected: boolean; events: BusyEvent[] }> {
  const res = await fetch("/api/calendar/external", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ from: from.toISOString(), to: to.toISOString(), ...(url ? { url } : {}) }),
  })
  const json = (await res.json().catch(() => ({}))) as { connected?: boolean; events?: BusyEvent[]; error?: string }
  if (!res.ok) throw new Error(json.error ?? "Kalendern kunde inte läsas")
  return { connected: Boolean(json.connected), events: json.events ?? [] }
}

/** Händelsens tider i lokal tid. Heldagar kommer som UTC-midnatt och läses som rena datum. */
export function busyRange(ev: BusyEvent): { start: Date; end: Date } {
  if (!ev.allDay) return { start: new Date(ev.start), end: new Date(ev.end) }
  const local = (iso: string) => {
    const [y, m, d] = iso.slice(0, 10).split("-").map(Number)
    return new Date(y, m - 1, d)
  }
  const start = local(ev.start)
  const end = local(ev.end)
  return { start, end: end > start ? end : new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1) }
}

/** Ligger händelsen (helt eller delvis) på dagen d? */
export function busyOnDay(ev: BusyEvent, d: Date): boolean {
  const { start, end } = busyRange(ev)
  const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const dayEnd = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)
  return start < dayEnd && (end > dayStart || (end.getTime() === start.getTime() && start >= dayStart))
}

/** Händelserna i din kalender för [from, to) – tomt när ingen kalender är ansluten. */
export function useExternalEvents(from: Date, to: Date) {
  const { source, demo } = useExternalSource()
  const [state, setState] = React.useState<{ key: string; events: BusyEvent[]; error: string | null } | null>(null)
  const fromIso = from.toISOString()
  const toIso = to.toISOString()
  const url = source.status === "connected" ? source.url : null
  const key = `${url}|${fromIso}|${toIso}`
  React.useEffect(() => {
    if (!url) return
    let alive = true
    fetchBusy(new Date(fromIso), new Date(toIso), demo ? url : undefined)
      .then((r) => alive && setState({ key, events: r.events, error: null }))
      .catch((e: Error) => alive && setState({ key, events: [], error: e.message }))
    return () => {
      alive = false
    }
  }, [url, demo, fromIso, toIso, key])
  // Bara svaret för den här veckan och länken räknas; annars tomt tills svaret kommer.
  const current = url && state?.key === key ? state : { events: [] as BusyEvent[], error: null }
  return { connected: Boolean(url), events: current.events, error: current.error }
}

const STEPS: { key: string; label: string; steps: string[] }[] = [
  {
    key: "google",
    label: "Google Kalender",
    steps: [
      "Öppna calendar.google.com på en dator.",
      "Kugghjulet → Inställningar → välj din kalender under ”Inställningar för mina kalendrar”.",
      "Under ”Integrera kalender”: kopiera ”Hemlig adress i iCal-format”.",
    ],
  },
  {
    key: "outlook",
    label: "Outlook",
    steps: [
      "Öppna Outlook på webben (outlook.com eller outlook.office.com).",
      "Inställningar → Kalender → Delade kalendrar → ”Publicera en kalender”.",
      "Välj kalendern och ”Kan visa alla detaljer” (eller bara när du är upptagen) → Publicera → kopiera ICS-länken.",
    ],
  },
  {
    key: "icloud",
    label: "iPhone / iCloud",
    steps: [
      "Öppna Kalender-appen → Kalendrar längst ned.",
      "Tryck på (i) vid din iCloud-kalender och slå på ”Offentlig kalender”.",
      "Tryck ”Dela länk” → Kopiera. (Kalendrar som bara ligger ”På min iPhone” kan inte delas.)",
    ],
  },
]

/** Fliken "Visa din kalender i appen" i Synka kalender. */
export function ExternalCalendarSection() {
  const { source, save, remove, demo } = useExternalSource()
  const [value, setValue] = React.useState("")
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [open, setOpen] = React.useState<string | null>(null)

  const connect = async (e: React.FormEvent) => {
    e.preventDefault()
    const norm = normalizeCalendarUrl(value)
    if (!norm.ok) return setError(norm.error)
    setBusy(true)
    setError(null)
    try {
      // Prova adressen innan den sparas (servern hämtar och tolkar den).
      const now = new Date()
      const r = await fetchBusy(now, new Date(now.getTime() + 14 * 86_400_000), norm.url)
      await save(norm.url)
      setValue("")
      toast.success(`${PROVIDER_LABEL[norm.provider]} är ansluten`, { description: `${r.events.length} händelser de närmaste två veckorna visas i Mina pass.` })
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kalendern kunde inte läsas")
    } finally {
      setBusy(false)
    }
  }

  if (source.status === "loading") return <Loader2 className="mx-auto size-5 animate-spin text-muted-foreground" aria-label="Laddar" />

  if (source.status === "connected") {
    const provider = (() => {
      try {
        return providerOf(new URL(source.url).hostname)
      } catch {
        return null
      }
    })()
    return (
      <section className="space-y-3" data-testid="ext-cal-connected">
        <div className="flex items-center gap-3 rounded-2xl border border-primary/30 bg-primary/[0.07] p-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
            <CalendarCheck2 className="size-5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{provider ? PROVIDER_LABEL[provider] : "Din kalender"} är ansluten</span>
            <span className="block truncate font-mono text-[11px] text-muted-foreground">{maskCalendarUrl(source.url)}</span>
          </span>
        </div>
        <p className="text-xs text-muted-foreground">Dina händelser visas som grå ”upptaget”-brickor i Mina pass. Bara du ser dem – din PT ser aldrig din kalender. Ändringar syns inom några minuter.</p>
        <Button
          type="button"
          variant="outline"
          className="w-full text-destructive"
          data-testid="ext-cal-remove"
          onClick={async () => {
            if (!(await confirmDialog({ title: "Koppla bort kalendern?", description: "Händelserna försvinner från Mina pass. Adressen raderas från Coavira.", confirmLabel: "Koppla bort" }))) return
            await remove()
            toast.success("Kalendern är bortkopplad")
          }}
        >
          <Unlink /> Koppla bort
        </Button>
      </section>
    )
  }

  return (
    <section className="space-y-3" data-testid="ext-cal-connect">
      <p className="text-sm text-muted-foreground">
        Se dina vanliga möten bredvid passen – utan att logga in med Google eller Apple. Klistra in din kalenders hemliga iCal-adress:
      </p>
      <div className="divide-y rounded-2xl border">
        {STEPS.map((p) => (
          <div key={p.key}>
            <button type="button" className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm font-medium" aria-expanded={open === p.key} onClick={() => setOpen(open === p.key ? null : p.key)}>
              {p.label}
              <ChevronDown className={cn("size-4 text-muted-foreground transition-transform", open === p.key && "rotate-180")} aria-hidden />
            </button>
            {open === p.key && (
              <ol className="list-decimal space-y-1 px-3 pb-3 pl-8 text-xs text-muted-foreground">
                {p.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            )}
          </div>
        ))}
      </div>
      <form onSubmit={connect} className="space-y-2" noValidate>
        <label htmlFor="ext-cal-url" className="sr-only">
          Kalenderns iCal-adress
        </label>
        <Input
          id="ext-cal-url"
          value={value}
          onChange={(e) => (setValue(e.target.value), setError(null))}
          placeholder="https://calendar.google.com/…/basic.ics"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          className="h-11 font-mono text-xs"
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "ext-cal-error" : undefined}
          data-testid="ext-cal-url"
        />
        {error && (
          <p id="ext-cal-error" role="alert" className="text-xs text-destructive" data-testid="ext-cal-error">
            {error}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={busy || !value.trim()} data-testid="ext-cal-connect-btn">
          {busy ? <Loader2 className="animate-spin" /> : <Link2 />} Anslut kalendern
        </Button>
      </form>
      <p className="text-[11px] text-muted-foreground">
        Adressen är hemlig – den som har den kan läsa kalendern. Den sparas {demo ? "bara i den här webbläsaren (demoläge)" : "i ditt konto"} och visas aldrig för din PT. Coavira läser bara, skriver aldrig i din kalender.
      </p>
    </section>
  )
}
