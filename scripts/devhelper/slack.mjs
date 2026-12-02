// Gemensamt för Dev Helper-skripten (v83, v85): händelsekön och Markdown → Slack.

export const isSlackWebhook = (url) => typeof url === "string" && /^https:\/\/hooks\.slack\.com\/(services|workflows|triggers)\/[\w/-]+$/.test(url.trim())

/**
 * v85: Dev Helper postar inte direkt i Slack. Händelser skickas till servern
 * (POST /api/crm/devlog) och kommer med i nästa samlade "Patch Notes".
 * Adressen härleds från SECURITY_REPORT_URL (samma server och hemlighet).
 * Utan inställning, eller med --dry-run, skrivs händelsen bara ut.
 */
export function devlogUrl(reportUrl = process.env.SECURITY_REPORT_URL) {
  const raw = reportUrl?.trim()
  if (!raw) return null
  try {
    const u = new URL("/api/crm/devlog", raw)
    return u.protocol === "https:" || process.env.SLACK_WEBHOOK_ALLOW_LOCAL === "1" ? u.toString() : null
  } catch {
    return null
  }
}

export async function postDevlog(event, { url = devlogUrl(), secret = process.env.SECURITY_REPORT_SECRET, dryRun = false } = {}) {
  if (dryRun || !url || !secret?.trim()) {
    console.log(JSON.stringify(event, null, 2))
    if (!dryRun) console.log("(SECURITY_REPORT_URL/SECURITY_REPORT_SECRET saknas – inget sparades)")
    return false
  }
  const res = await fetch(url, {
    method: "POST",
    headers: { authorization: `Bearer ${secret.trim()}`, "content-type": "application/json" },
    body: JSON.stringify(event),
  })
  if (!res.ok) throw new Error(`Servern svarade ${res.status}: ${(await res.text()).slice(0, 200)}`)
  console.log("Sparad till nästa Patch Notes.")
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
