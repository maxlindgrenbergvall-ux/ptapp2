/**
 * Personerna bakom knapparna "Simons möten" / "Max möten" (v85).
 *
 *   SLACK_MEETING_PEOPLE="Simon=simon@coavira.fit,Max=max@coavira.fit"
 *
 * Utan variabeln används personkalendrarna i GOOGLE_CALENDAR_IDS (namnet tas
 * från e-postadressen: max@… → Max). En persons möten är möten i hens Google
 * Kalender och CRM-samtal som hen bokade. E-postadresserna skickas aldrig till
 * Slack – bara nyckeln (t.ex. "simon") ligger i knappens värde.
 */
export type Person = { key: string; name: string; emails: string[] }

const keyOf = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 30)

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
const isPersonalCalendar = (id: string) => /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(id) && !/@(group|resource)\.calendar\.google\.com$/i.test(id)

export function meetingPeople(env: Record<string, string | undefined> = process.env): Person[] {
  const raw = env.SLACK_MEETING_PEOPLE?.trim()
  const people = new Map<string, Person>()
  const add = (name: string, email: string) => {
    const n = name.trim().slice(0, 40)
    const e = email.trim().toLowerCase()
    const key = keyOf(n)
    if (!n || !key || !isPersonalCalendar(e)) return
    const p = people.get(key) ?? { key, name: n, emails: [] }
    if (!p.emails.includes(e)) p.emails.push(e)
    people.set(key, p)
  }
  if (raw) {
    for (const part of raw.split(",")) {
      const [name, email] = part.split("=")
      if (name && email) add(name, email)
    }
  } else {
    for (const id of (env.GOOGLE_CALENDAR_IDS ?? "").split(",").map((s) => s.trim())) {
      if (isPersonalCalendar(id)) add(capitalize(id.split("@")[0].split(/[._+-]/)[0]), id)
    }
  }
  return [...people.values()].slice(0, 5)
}

/** "Simons möten", men "Max möten" (namn på s/x/z får inget extra s). */
export const possessive = (name: string) => (/[sxz]$/i.test(name) ? name : `${name}s`)

/** Förnamn för e-postadresserna som äger ett möte. */
export function ownerNames(owners: string[] | undefined, people: Person[]): string[] {
  const names = new Set<string>()
  for (const o of owners ?? []) {
    const p = people.find((x) => x.emails.includes(o.toLowerCase()))
    if (p) names.add(p.name)
  }
  return [...names]
}

export const isOwnedBy = (owners: string[] | undefined, person: Person) => (owners ?? []).some((o) => person.emails.includes(o.toLowerCase()))
