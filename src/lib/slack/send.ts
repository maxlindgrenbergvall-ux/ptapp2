import "server-only"

import type { SlackMessage } from "@/lib/slack/messages"

/**
 * Slackbottarnas webhookar (v83). Varje bot är en egen Slack-app med en
 * inkommande webhook till sin kanal – namnet och ikonen kommer från appen.
 *   SLACK_MEETINGS_WEBHOOK_URL – "Coavira Möten"
 *   SLACK_DEV_WEBHOOK_URL      – "Dev Helper"
 * Bara https://hooks.slack.com/… godtas (SLACK_WEBHOOK_ALLOW_LOCAL=1 släpper
 * igenom http://localhost för testerna).
 */
export type Bot = "meetings" | "dev"

export function webhookUrl(bot: Bot, env: Record<string, string | undefined> = process.env): string | null {
  const raw = (bot === "meetings" ? env.SLACK_MEETINGS_WEBHOOK_URL : env.SLACK_DEV_WEBHOOK_URL)?.trim()
  if (!raw) return null
  if (/^https:\/\/hooks\.slack\.com\/(services|workflows|triggers)\/[\w/-]+$/.test(raw)) return raw
  if (env.SLACK_WEBHOOK_ALLOW_LOCAL === "1" && /^http:\/\/(localhost|127\.0\.0\.1):\d+\//.test(raw)) return raw
  return null
}

/** Varför en webhook inte används – utan att visa värdet: saknas, eller fel format (t.ex. citattecken eller fel adress). */
export function webhookProblem(bot: Bot, env: Record<string, string | undefined> = process.env): "missing" | "invalid_format" | null {
  const raw = (bot === "meetings" ? env.SLACK_MEETINGS_WEBHOOK_URL : env.SLACK_DEV_WEBHOOK_URL)?.trim()
  if (!raw) return "missing"
  return webhookUrl(bot, env) ? null : "invalid_format"
}

export async function postToSlack(url: string, message: SlackMessage): Promise<void> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: message.text, blocks: message.blocks, unfurl_links: false, unfurl_media: false }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`Slack svarade ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`)
}
