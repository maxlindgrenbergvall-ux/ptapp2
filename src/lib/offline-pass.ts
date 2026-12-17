"use client"

/**
 * Passet utan uppkoppling (v96). På gymmet kan nätet försvinna. Datalagret
 * klarar det redan (offlinekön), men ett vanligt sidbyte till /klient/pass/…
 * måste hämta sidan från servern – utan nät hamnade man på webbläsarens
 * felsida mitt i passet.
 *
 * Utan nät öppnas passet därför direkt i appens skal: adressen byts lokalt
 * (history.pushState, som Next.js följer i usePathname) och ClientShell visar
 * passloggern i stället för sidan under. Tillbaka/klart går samma väg
 * tillbaka (history.back). Allt som loggas ligger i offlinekön och skickas
 * när nätet är tillbaka. Med nät är allt som förut.
 */
import * as React from "react"

type Router = { push: (href: string) => void; back: () => void }

let offlinePass: string | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

const isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false

export const passHref = (id: string) => `/klient/pass/${encodeURIComponent(id)}`

/** Öppna ett pass – via servern med nät, direkt i skalet utan. */
export function openPass(router: Router, id: string) {
  if (!isOffline()) return router.push(passHref(id))
  offlinePass = id
  window.history.pushState(null, "", passHref(id))
  emit()
}

/** Lämna passet. Öppnades det utan nät går vi tillbaka samma väg (ingen server). */
export function leavePass(router: Router, home: string) {
  if (offlinePass || isOffline()) {
    if (window.history.length > 1) return window.history.back()
  }
  router.push(home)
}

/** Passet som visas i skalet utan nät, om adressen fortfarande är dess. */
export function useOfflinePass(pathname: string): string | null {
  const id = React.useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => offlinePass,
    () => null
  )
  const visible = id !== null && pathname === passHref(id)
  // Lämnat passet (tillbaka i historiken): glöm det. Next uppdaterar sökvägen efter
  // pushState en bit senare, så passet glöms först när adressen VARIT passets och sedan bytts.
  const shown = React.useRef(false)
  React.useEffect(() => {
    if (visible) shown.current = true
    else if (id !== null && shown.current) {
      shown.current = false
      offlinePass = null
      emit()
    }
  }, [id, visible])
  return visible ? id : null
}

/**
 * En länk till ett pass som fungerar även utan nät: med nät en vanlig
 * Next-länk (onClick gör inget), utan nät öppnas passet i skalet.
 */
export function passLinkClick(router: Router, id: string) {
  return (e: React.MouseEvent) => {
    if (!isOffline() || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    openPass(router, id)
  }
}
