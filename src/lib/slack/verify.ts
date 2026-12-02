import "server-only"

import { createHmac } from "node:crypto"

import { safeEqual } from "@/lib/slack/auth"
import type { Bot } from "@/lib/slack/send"

/**
 * Slacks signaturer (v85) för knappar och slash-kommandon.
 * Varje Slack-app har en egen "Signing Secret" (Basic Information → App Credentials):
 *   SLACK_MEETINGS_SIGNING_SECRET – Coavira Möten
 *   SLACK_DEV_SIGNING_SECRET      – Dev Helper
 * Signaturen är HMAC-SHA256 av "v0:<tidsstämpel>:<rå kropp>". Anrop äldre än
 * fem minuter avvisas (skydd mot återuppspelning).
 */
const MAX_SKEW_SEC = 5 * 60

export function slackSignature(secret: string, timestamp: string, body: string): string {
  return `v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex")}`
}

export function signingSecret(bot: Bot, env: Record<string, string | undefined> = process.env): string | null {
  const s = (bot === "meetings" ? env.SLACK_MEETINGS_SIGNING_SECRET : env.SLACK_DEV_SIGNING_SECRET)?.trim()
  return s && s.length >= 16 ? s : null
}

/** Diagnos utan att visa värdet: saknas, för kort (under 16 tecken) eller ok. */
export function signingProblem(bot: Bot, env: Record<string, string | undefined> = process.env): "missing" | "too_short" | null {
  const s = (bot === "meetings" ? env.SLACK_MEETINGS_SIGNING_SECRET : env.SLACK_DEV_SIGNING_SECRET)?.trim()
  if (!s) return "missing"
  return s.length >= 16 ? null : "too_short"
}

/** Vilken app skickade anropet? null = ogiltig eller för gammal signatur. */
export function verifySlackRequest(
  headers: Headers,
  body: string,
  bots: Bot[],
  nowSec = Math.floor(Date.now() / 1000),
  env: Record<string, string | undefined> = process.env
): Bot | null {
  const ts = headers.get("x-slack-request-timestamp") ?? ""
  const sig = headers.get("x-slack-signature") ?? ""
  if (!/^\d{9,11}$/.test(ts) || Math.abs(nowSec - Number(ts)) > MAX_SKEW_SEC || !sig.startsWith("v0=")) return null
  for (const bot of bots) {
    const secret = signingSecret(bot, env)
    if (secret && safeEqual(sig, slackSignature(secret, ts, body))) return bot
  }
  return null
}

/** response_url från Slack – bara Slacks egna adresser (localhost i testerna). */
export function isSlackResponseUrl(url: unknown, env: Record<string, string | undefined> = process.env): url is string {
  if (typeof url !== "string") return false
  if (/^https:\/\/hooks\.slack\.com\/[\w/.-]+$/.test(url)) return true
  return env.SLACK_WEBHOOK_ALLOW_LOCAL === "1" && /^http:\/\/(localhost|127\.0\.0\.1):\d+\/[\w/.-]*$/.test(url)
}

export async function respond(responseUrl: string, payload: Record<string, unknown>): Promise<void> {
  const res = await fetch(responseUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`Slack (response_url) svarade ${res.status}`)
}
