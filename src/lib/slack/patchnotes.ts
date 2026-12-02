import "server-only"

import type { SupabaseClient } from "@supabase/supabase-js"

import { claimDevlog, releaseDevlog } from "@/lib/slack/data"
import { postToSlack, webhookUrl } from "@/lib/slack/send"
import { respond } from "@/lib/slack/verify"

/**
 * Skickar Patch Notes nu (/patchnotes eller knappen "Skicka till kanalen").
 * Postas via Dev Helpers webhook (samma kanal som alltid); finns ingen webhook
 * postas den i kanalen där kommandot skrevs (response_url, in_channel).
 * Misslyckas utskicket läggs händelserna tillbaka i kön.
 */
export async function sendPatchNotesNow(db: SupabaseClient, responseUrl: string | null): Promise<{ status: "sent" | "empty" | "failed"; count: number; error?: string }> {
  const claimed = await claimDevlog(db, new Date())
  if (claimed.error) return { status: "failed", count: 0, error: claimed.error }
  if (!claimed.message) return { status: "empty", count: 0 }
  try {
    const url = webhookUrl("dev")
    if (url) await postToSlack(url, claimed.message)
    else if (responseUrl) await respond(responseUrl, { response_type: "in_channel", ...claimed.message })
    else throw new Error("SLACK_DEV_WEBHOOK_URL saknas")
    return { status: "sent", count: claimed.ids.length }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    await releaseDevlog(db, claimed.ids, msg)
    return { status: "failed", count: claimed.ids.length, error: msg }
  }
}

/** Får den här Slack-användaren skicka Patch Notes? (SLACK_PATCHNOTES_USERS = Slack-användar-id:n, tomt = alla i arbetsytan.) */
export function mayPublishPatchNotes(userId: unknown, env: Record<string, string | undefined> = process.env): boolean {
  const allowed = (env.SLACK_PATCHNOTES_USERS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
  return !allowed.length || (typeof userId === "string" && allowed.includes(userId))
}
