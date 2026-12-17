"use client"

/**
 * Skickar en felrapport (v96) till /api/track/error. Anonymt: ingen användare,
 * inget konto, ingen IP sparas – bara ett tvättat felmeddelande, sidans mall
 * (":id" i stället för id:n), plattform och appversion.
 *
 * Samma fel skickas bara en gång per sidvisning, högst tio olika, och aldrig
 * när nätet är borta (då är felet nätet).
 */
import { isNoise, scrubMessage, scrubPath } from "@/lib/errors/scrub"

export type ErrorKind = "render" | "error" | "rejection"

const MAX_PER_PAGE = 10
const sent = new Set<string>()

function platform(): "web" | "ios" | "android" {
  const ua = navigator.userAgent
  if (!/CoaviraApp/.test(ua)) return "web"
  return /Android/.test(ua) ? "android" : "ios"
}

export function reportError(kind: ErrorKind, error: unknown, extra: { digest?: string; source?: string } = {}) {
  try {
    if (typeof window === "undefined" || !navigator.onLine) return
    const raw = error instanceof Error ? `${error.name}: ${error.message}` : String(error ?? "")
    if (isNoise(raw, extra.source)) return
    const message = scrubMessage(raw)
    const key = `${kind}|${message}`
    if (sent.has(key) || sent.size >= MAX_PER_PAGE) return
    sent.add(key)
    const body = JSON.stringify({ kind, message, digest: extra.digest?.slice(0, 40), path: scrubPath(window.location.pathname), platform: platform() })
    const blob = new Blob([body], { type: "application/json" })
    if (!navigator.sendBeacon?.("/api/track/error", blob)) {
      void fetch("/api/track/error", { method: "POST", body, headers: { "content-type": "application/json" }, keepalive: true }).catch(() => {})
    }
  } catch {
    // Rapporteringen får aldrig själv orsaka fel.
  }
}

/** Fångar fel som ingen felgräns tar hand om (händelser, timers, promises). */
export function installGlobalErrorReporting(): () => void {
  const onError = (e: ErrorEvent) => reportError("error", e.error ?? e.message, { source: e.filename })
  const onRejection = (e: PromiseRejectionEvent) => reportError("rejection", e.reason)
  window.addEventListener("error", onError)
  window.addEventListener("unhandledrejection", onRejection)
  return () => {
    window.removeEventListener("error", onError)
    window.removeEventListener("unhandledrejection", onRejection)
  }
}
