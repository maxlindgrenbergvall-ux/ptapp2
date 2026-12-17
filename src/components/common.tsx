import { Star } from "lucide-react"
import type * as React from "react"

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { AnimatedNumber } from "@/components/motion"
import { cn } from "@/lib/utils"
import { SPECIALTY_LABEL, type ClientStatus, type Specialty } from "@/types/domain"

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return "?"
  return parts
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase()
}

/** Bara bildadresser som faktiskt kan visas; allt annat ger reservavataren. */
export function safeImageSrc(src: string | undefined | null): string | undefined {
  if (!src) return undefined
  const s = src.trim()
  if (/^https:\/\/\S+$/i.test(s) || /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(s) || s.startsWith("blob:")) return s
  return undefined
}

// Fast färg per person (samma namn ger alltid samma ton), dämpad så att initialerna syns i båda lägena.
// Initialerna blandas med textfärgen (mörkare i ljust läge, ljusare i mörkt) så att de klarar
// WCAG-kontrasten 4,5:1 mot den tonade bakgrunden (v96).
const AVATAR_TONES = [
  "bg-primary/15 text-[color-mix(in_oklab,var(--color-primary)_55%,var(--color-foreground))]",
  "bg-chart-1/15 text-[color-mix(in_oklab,var(--color-chart-1)_55%,var(--color-foreground))]",
  "bg-chart-2/15 text-[color-mix(in_oklab,var(--color-chart-2)_55%,var(--color-foreground))]",
  "bg-chart-3/15 text-[color-mix(in_oklab,var(--color-chart-3)_55%,var(--color-foreground))]",
  "bg-macro-fat/15 text-[color-mix(in_oklab,var(--color-macro-fat)_55%,var(--color-foreground))]",
]
function toneFor(name: string) {
  let h = 0
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return AVATAR_TONES[h % AVATAR_TONES.length]
}

/**
 * Profilbild med stabil reserv: visar initialer tills bilden laddats, och
 * permanent om bilden saknas, är ogiltig eller inte går att ladda.
 */
export function PersonAvatar({ name, src, className, decorative }: { name: string; src?: string; className?: string; decorative?: boolean }) {
  const image = safeImageSrc(src)
  // decorative: bilden sitter i en länk/knapp som redan har ett namn (t.ex. "Profilinställningar").
  const fallbackA11y = decorative ? { "aria-hidden": true as const } : { role: "img", "aria-label": name }
  return (
    <Avatar className={className}>
      {image && <AvatarImage key={image} src={image} alt={decorative ? "" : `Profilbild för ${name}`} className="object-cover" />}
      <AvatarFallback className={cn("font-semibold", toneFor(name))} {...fallbackA11y}>
        {initials(name)}
      </AvatarFallback>
    </Avatar>
  )
}

export function SpecialtyBadge({ specialty }: { specialty: Specialty }) {
  return <Badge variant="secondary">{SPECIALTY_LABEL[specialty]}</Badge>
}

const STATUS: Record<ClientStatus, { label: string; dot: string }> = {
  active: { label: "Aktiv", dot: "bg-success" },
  paused: { label: "Pausad", dot: "bg-warning" },
  pending: { label: "Ny förfrågan", dot: "bg-chart-1" },
}

/** Status visas alltid med text + prick, aldrig bara färg. */
export function ClientStatusBadge({ status }: { status: ClientStatus }) {
  const s = STATUS[status]
  return (
    <Badge variant="outline" className="gap-1.5 font-normal">
      <span className={cn("size-1.5 rounded-full", s.dot)} aria-hidden />
      {s.label}
    </Badge>
  )
}

export function Rating({ value, count }: { value: number; count?: number }) {
  return (
    <span className="inline-flex items-center gap-1 text-sm tabular">
      <Star className="size-3.5 fill-current text-warning" aria-hidden />
      <span className="font-medium">{value.toFixed(1)}</span>
      {count !== undefined && <span className="text-muted-foreground">({count})</span>}
      <span className="sr-only">av 5 stjärnor</span>
    </span>
  )
}

export function StatTile({
  label,
  value,
  sub,
  icon: Icon,
}: {
  label: string
  value: React.ReactNode
  sub?: React.ReactNode
  icon?: React.ComponentType<{ className?: string }>
}) {
  return (
    <div className="reel-card rounded-3xl border border-border/70 bg-card p-4 shadow-card">
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        {label}
        {Icon && <Icon className="size-4" />}
      </div>
      {/* v51: siffror räknas mjukt upp när kortet visas. */}
      <div className="mt-2 text-3xl font-extrabold tracking-[-0.03em] tabular">{typeof value === "number" ? <AnimatedNumber value={value} /> : value}</div>
      {sub && <div className="mt-1 text-xs text-muted-foreground">{sub}</div>}
    </div>
  )
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string
  description?: React.ReactNode
  actions?: React.ReactNode
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="space-y-1">
        <h1 className="reel-title text-[1.75rem] leading-tight font-extrabold tracking-[-0.035em] text-balance sm:text-4xl">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">{actions}</div>}
    </div>
  )
}

/**
 * Tomt läge (v46): säger vad som saknas, varför det är lugnt och – när det finns
 * något vettigt att göra – en tydlig nästa handling (`action`, t.ex. en knapp).
 * Tonar in mjukt och ikonen landar med en lätt fjäder (bara transform/opacity).
 *   - `tone="done"`: något är avklarat (t.ex. inga olästa) – ikonen i accentfärg.
 *   - `compact`: mindre luft, för tomma lägen inne i kort och listor.
 */
export function EmptyState({
  icon: Icon,
  title,
  text,
  action,
  tone = "muted",
  compact = false,
  className,
  ...rest
}: {
  icon: React.ComponentType<{ className?: string }>
  title: string
  text?: string
  action?: React.ReactNode
  tone?: "muted" | "done"
  compact?: boolean
  className?: string
} & Omit<React.HTMLAttributes<HTMLDivElement>, "title">) {
  return (
    <div className={cn("rise-in flex flex-col items-center gap-2 text-center", compact ? "px-4 py-6" : "rounded-2xl border border-dashed bg-card/40 p-8", className)} {...rest}>
      <span className={cn("settle-in mb-1 flex items-center justify-center rounded-full [animation-delay:80ms]", compact ? "size-10" : "size-12", tone === "done" ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground")}>
        <Icon className="size-5" />
      </span>
      <p className="font-medium">{title}</p>
      {text && <p className="max-w-sm text-sm text-pretty text-muted-foreground">{text}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

export function MacroBar({ label, unit, value, target }: { label: string; unit: string; value: number; target: number }) {
  const pct = target ? Math.round((value / target) * 100) : 0
  const off = target > 0 && Math.abs(pct - 100) > 10
  return (
    <div className="space-y-1.5">
      <div className="flex justify-between text-sm">
        <span>{label}</span>
        <span className="tabular">
          <span className="font-medium">{value}</span>
          <span className="text-muted-foreground"> / {target} {unit}</span>
        </span>
      </div>
      <Progress value={Math.min(pct, 100)} className="h-2" aria-label={`${label}: ${pct} procent av målet`} />
      {off && (
        <p className="text-xs text-muted-foreground tabular">
          {value > target ? `${value - target} ${unit} över målet` : `${target - value} ${unit} kvar`}
        </p>
      )}
    </div>
  )
}
