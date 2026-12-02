import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { claimDevlog, loadMeetings, loadPipeline } from "@/lib/slack/data"
import type { Meeting, SlackMessage } from "@/lib/slack/messages"
import { meetingPeople } from "@/lib/slack/people"
import { fridayReport, morningReport, sundayReport } from "@/lib/slack/reports"
import { mondayOf, reportRanges, stockholmMidnight, type ReportKind } from "@/lib/slack/schedule"

export type BuiltReport = {
  message: SlackMessage | null
  errors: string[]
  /** Patch Notes: händelserna som togs ur kön (läggs tillbaka om utskicket misslyckas). */
  devlogIds?: string[]
}

/** Bygger en rapport för en svensk kalenderdag. Hämtar bara den data rapporten behöver. */
export async function buildReport(db: SupabaseClient, kind: ReportKind, date: string, now: Date, crmBase: string | null): Promise<BuiltReport> {
  if (kind === "patchnotes") {
    const r = await claimDevlog(db, now)
    return { message: r.message, errors: r.error ? [`devlog: ${r.error}`] : [], devlogIds: r.ids }
  }
  const people = meetingPeople()
  const errors: string[] = []
  const ranges = reportRanges(kind, date, now)
  const from = new Date(Math.min(...ranges.map((r) => r.from.getTime())))
  const to = new Date(Math.max(...ranges.map((r) => r.to.getTime())))
  const loaded = await loadMeetings(db, from, to)
  errors.push(...loaded.errors)
  const within = (ms: Meeting[], r: { from: Date; to: Date }) => ms.filter((m) => Date.parse(m.start) >= r.from.getTime() && Date.parse(m.start) < r.to.getTime())

  switch (kind) {
    case "morning":
      return { message: morningReport({ date, meetings: within(loaded.meetings, ranges[0]), people, crmBase, errors: loaded.errors }), errors }
    case "sunday": {
      const weekStart = stockholmMidnight(mondayOf(date))
      const pipe = await loadPipeline(db, weekStart, now)
      if (pipe.error) errors.push(`pipeline: ${pipe.error}`)
      return {
        message: sundayReport({ date, now, lastWeek: within(loaded.meetings, ranges[0]), nextWeek: within(loaded.meetings, ranges[1]), pipeline: pipe.pipeline, people, crmBase }),
        errors,
      }
    }
    case "friday": {
      // Möten: måndag 00:00 till nu. Pipelinen: de senaste 7 dagarna (sedan förra
      // fredagens analys), så att även helgens rörelser kommer med.
      const pipe = await loadPipeline(db, new Date(now.getTime() - 7 * 86_400_000), now)
      if (pipe.error) errors.push(`pipeline: ${pipe.error}`)
      return { message: fridayReport({ date, now, week: within(loaded.meetings, ranges[0]), pipeline: pipe.pipeline, people }), errors }
    }
  }
}
