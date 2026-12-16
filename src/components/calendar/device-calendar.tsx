"use client"

import { CalendarDays } from "lucide-react"
import * as React from "react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  DEVICE_CALENDAR_CHANGED,
  deviceCalendarAvailable,
  deviceCalendarOn,
  listDeviceEvents,
  turnOffDeviceCalendar,
  turnOnDeviceCalendar,
  type BusyEvent,
} from "@/lib/native/device-calendar"

type Status = { available: boolean; on: boolean }

/** Finns telefonens kalender, och är den påslagen? (Läses efter hydreringen.) */
export function useDeviceCalendarStatus(): Status {
  const [status, setStatus] = React.useState<Status>({ available: false, on: false })
  React.useEffect(() => {
    const read = () => setStatus({ available: deviceCalendarAvailable(), on: deviceCalendarOn() })
    read()
    window.addEventListener(DEVICE_CALENDAR_CHANGED, read)
    return () => window.removeEventListener(DEVICE_CALENDAR_CHANGED, read)
  }, [])
  return status
}

/** Telefonens möten för [from, to) – tomt när kalendern inte är påslagen. */
export function useDeviceEvents(from: Date, to: Date, on: boolean): BusyEvent[] {
  const [state, setState] = React.useState<{ key: string; events: BusyEvent[] } | null>(null)
  const fromMs = from.getTime()
  const toMs = to.getTime()
  const key = `${fromMs}|${toMs}`
  React.useEffect(() => {
    if (!on) return
    let alive = true
    const load = () =>
      listDeviceEvents(new Date(fromMs), new Date(toMs))
        .then((events) => alive && setState({ key, events }))
        .catch(() => alive && setState({ key, events: [] }))
    void load()
    // Nya möten syns när man kommer tillbaka till appen.
    const onVisible = () => document.visibilityState === "visible" && void load()
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      alive = false
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [on, fromMs, toMs, key])
  return on && state?.key === key ? state.events : []
}

/** En rad under veckan: knappen för att slå på, eller en diskret "Dölj". Bara i appen. */
export function DeviceCalendarToggle({ status }: { status: Status }) {
  const [busy, setBusy] = React.useState(false)
  if (!status.available) return null
  if (status.on) {
    return (
      <p className="mt-2 flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground" data-testid="device-cal-on">
        <CalendarDays className="size-3" aria-hidden /> Dina möten visas i grått, bara för dig ·
        <button type="button" className="font-medium underline-offset-2 hover:underline" onClick={turnOffDeviceCalendar} data-testid="device-cal-off">
          Dölj
        </button>
      </p>
    )
  }
  return (
    <Button
      variant="ghost"
      size="sm"
      className="mt-2 w-full text-muted-foreground"
      disabled={busy}
      data-testid="device-cal-on-btn"
      onClick={async () => {
        setBusy(true)
        try {
          const ok = await turnOnDeviceCalendar()
          if (!ok) toast("Kalendern är inte tillåten", { description: "Tillåt Kalender för Coavira i telefonens inställningar." })
        } catch {
          toast.error("Kalendern kunde inte öppnas")
        } finally {
          setBusy(false)
        }
      }}
    >
      <CalendarDays /> Visa min kalender
    </Button>
  )
}
