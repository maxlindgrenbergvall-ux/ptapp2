// Gemensamt för Dev Helper-skripten (v83): Slack-webhook och Markdown → Slack.
// Webhooken kommer från SLACK_DEV_WEBHOOK_URL (GitHub-hemlighet). Saknas den
// skrivs meddelandet bara ut.

export const isSlackWebhook = (url) => typeof url === "string" && /^https:\/\/hooks\.slack\.com\/(services|workflows|triggers)\/[\w/-]+$/.test(url.trim())

/** Skickar till Slack (eller skriver ut med --dry-run / utan webhook). Returnerar true om det postades. */
export async function postSlack(message, { webhook = process.env.SLACK_DEV_WEBHOOK_URL, dryRun = false } = {}) {
  if (dryRun || !webhook) {
    console.log(JSON.stringify(message, null, 2))
    if (!dryRun) console.log("(SLACK_DEV_WEBHOOK_URL saknas – inget postades)")
    return false
  }
  if (!isSlackWebhook(webhook) && process.env.SLACK_WEBHOOK_ALLOW_LOCAL !== "1") throw new Error("SLACK_DEV_WEBHOOK_URL är inte en Slack-webhook")
  const res = await fetch(webhook.trim(), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...message, unfurl_links: false, unfurl_media: false }),
  })
  if (!res.ok) throw new Error(`Slack svarade ${res.status}: ${(await res.text()).slice(0, 200)}`)
  return true
}

export const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/** README-Markdown → Slack mrkdwn (rubriker, fetstil, listor, länkar). Relativa länkar pekar på linkBase (t.ex. GitHub). */
export function markdownToMrkdwn(md, { linkBase } = {}) {
  return md
    .split("\n")
    .map((line) => {
      let l = esc(line)
      l = l.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, "<$2|$1>")
      if (linkBase) l = l.replace(/\[([^\]]+)\]\(([\w./-]+)\)/g, (_, text, path) => `<${linkBase}/${path.replace(/^\.?\//, "")}|${text}>`)
      l = l.replace(/\*\*([^*]+)\*\*/g, "*$1*")
      const h = l.match(/^#{2,6}\s+(.*)$/)
      if (h) return `*${h[1].replace(/\*/g, "")}*`
      const b = l.match(/^(\s*)[-*]\s+(.*)$/)
      if (b) return `${b[1].length >= 2 ? "    ◦" : "•"} ${b[2]}`
      const n = l.match(/^(\s*)(\d+)\.\s+(.*)$/)
      if (n) return `${n[1].length >= 2 ? "    " : ""}${n[2]}. ${n[3]}`
      return l
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

/** Delar en lång text i Slack-sektioner (högst 2 900 tecken var, radvis). */
export function sections(text, maxBlocks = 8) {
  const out = []
  let cur = ""
  for (const line of text.split("\n")) {
    if ((cur + "\n" + line).length > 2900) {
      out.push(cur)
      cur = line
    } else cur = cur ? `${cur}\n${line}` : line
  }
  if (cur) out.push(cur)
  const blocks = out.slice(0, maxBlocks).map((t) => ({ type: "section", text: { type: "mrkdwn", text: t } }))
  return { blocks, truncated: out.length > maxBlocks }
}
