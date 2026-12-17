"use client"

import * as React from "react"

import { installGlobalErrorReporting } from "@/lib/errors/report"

/** v96: rapporterar fel som ingen felgräns fångar (anonymt och tvättat). Ritar inget. */
export function ErrorReporter() {
  React.useEffect(() => installGlobalErrorReporting(), [])
  return null
}
