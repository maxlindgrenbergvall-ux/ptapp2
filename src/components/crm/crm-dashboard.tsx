"use client"

import { DndContext, PointerSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core"
import { BarChart3, CheckCheck, ScanSearch, Sparkles, FilePen, Flame, GripVertical, Inbox, LayoutList, Mail, MailCheck, PhoneCall, Plus, Radar, RefreshCw, Search, Send, ShieldCheck, SquareKanban, Users, X } from "lucide-react"
import * as React from "react"
import { toast } from "sonner"

import { EmptyState } from "@/components/common"
import { AddLeadDialog } from "@/components/crm/add-lead-dialog"
import { LeadDrawer } from "@/components/crm/lead-drawer"
import { OutreachDialog, TemplatesDialog } from "@/components/crm/outreach-dialog"
import { ProspectBanner, ProspectDialog, useProspectJob } from "@/components/crm/prospect"
import { ApiError, CompanyTypeBadge, crm, EmailStatusText, fmtDate, fmtDateTime, ScoreBadge, SegmentBadge, StatusBadge } from "@/components/crm/parts"
import { StatsView } from "@/components/crm/stats-view"
import { EmailReview } from "@/components/crm/email-review"
import { needsReview, ReviewQueue } from "@/components/crm/review-queue"
import { TodayView } from "@/components/crm/today-view"
import { AnimatedNumber } from "@/components/motion"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { QueueConfig } from "@/lib/crm/outreach"
import { COMPANY_TYPE_LABEL } from "@/lib/crm/enrichment/decide"
import { COMPANY_FORM_LABEL, COMPANY_FORMS, LEGAL_BASES, LEGAL_LABEL, SEGMENT_LABEL, SEGMENTS, STATUS_LABEL, STATUSES, type Activity, type CompanyForm, type EmailLog, type EmailTemplate, type Lead, type LegalBasis, type Segment, type Status } from "@/lib/crm/types"
import { cn } from "@/lib/utils"

interface Config {
  demo: boolean
  search: boolean
  instagram: boolean
  sender: boolean
  /** v53: avsändarens namn i mejlen ({{avsändare}}), null = saknas. */
  senderName: string | null
  queue: QueueConfig
}
interface Boot {
  leads: Lead[]
  templates: EmailTemplate[]
  logs: EmailLog[]
  suppressed: number
  activities: Activity[]
  /** Nya konverteringar som hittades när CRM:et öppnades. */
  converted?: number
  config: Config
}
type View = "review" | "today" | "list" | "kanban" | "queue" | "stats"
type ScoreFilter = "all" | "high" | "mid" | "low"
const ALL = "all"

/**
 * CRM-dashboarden (/admin/leads, v47): KPI:er, snabbfilter, lista eller
 * pipeline (kanban), sidopanel per lead och utskickskön.
 *
 * All data hämtas en gång och filtreras i webbläsaren (ett CRM av den här
 * storleken ryms gott i minnet), så filter och vybyten är omedelbara. Ändringar
 * visas direkt och rullas tillbaka om servern säger nej.
 */
export function CrmDashboard() {
  const [boot, setBoot] = React.useState<Boot | null>(null)
  /** null = laddat (eller laddar), annars felmeddelandet från servern. */
  const [failed, setFailed] = React.useState<string | null>(null)
  const [view, setView] = React.useState<View>("list")
  const [q, setQ] = React.useState("")
  const [segment, setSegment] = React.useState<Segment | typeof ALL>(ALL)
  const [status, setStatus] = React.useState<Status | typeof ALL>(ALL)
  const [score, setScore] = React.useState<ScoreFilter>("all")
  const [city, setCity] = React.useState(ALL)
  const [selected, setSelected] = React.useState<Set<string>>(new Set())
  const [openId, setOpenId] = React.useState<string | null>(null)
  const toggle = React.useCallback(
    (id: string) =>
      setSelected((s) => {
        const next = new Set(s)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      }),
    []
  )
  // v83: länkar från Slack (?lead=<id>) öppnar leaden direkt.
  React.useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("lead")
    if (!id) return
    const t = window.setTimeout(() => setOpenId(id), 0)
    return () => window.clearTimeout(t)
  }, [])
  const [adding, setAdding] = React.useState(false)
  const [outreach, setOutreach] = React.useState<string[] | null>(null)
  const [editingTemplates, setEditingTemplates] = React.useState(false)
  const [prospecting, setProspecting] = React.useState(false)

  React.useEffect(() => {
    crm<Boot>("bootstrap")
      .then((b) => {
        setBoot(b)
        if (b.converted) toast.success(`${b.converted} ${b.converted === 1 ? "lead har" : "leads har"} registrerat ett PT-konto`, { description: "Markerade som kunder." })
      })
      .catch((e) => setFailed(e instanceof ApiError ? e.message : "Servern svarade inte."))
  }, [])
  // v50: automatisk prospektering – nya leads dyker upp i listan medan jobbet går.
  // v93: lätt omladdning – bara leads, inte loggar/aktiviteter/konverteringar.
  const refreshLeads = React.useCallback(() => crm<{ leads: Lead[] }>("lead.list").then((b) => setBoot((cur) => (cur ? { ...cur, leads: b.leads } : cur))), [])
  const reload = React.useCallback(() => {
    refreshLeads().catch(() => {})
  }, [refreshLeads])
  const [job, setJob] = useProspectJob(Boolean(boot?.config.instagram), reload)

  const leads = React.useMemo(() => boot?.leads ?? [], [boot])
  const logs = React.useMemo(() => boot?.logs ?? [], [boot])
  const activities = React.useMemo(() => boot?.activities ?? [], [boot])
  const setLeads = React.useCallback((fn: (leads: Lead[]) => Lead[]) => setBoot((b) => (b ? { ...b, leads: fn(b.leads) } : b)), [])
  const upsert = React.useCallback((lead: Lead) => setLeads((ls) => (ls.some((l) => l.id === lead.id) ? ls.map((l) => (l.id === lead.id ? lead : l)) : [lead, ...ls])), [setLeads])

  const cities = React.useMemo(() => [...new Set(leads.map((l) => l.city).filter((c): c is string => Boolean(c)))].sort((a, b) => a.localeCompare(b, "sv")), [leads])
  // v93: sökningen filtrerar i bakgrunden – fältet svarar direkt även med hundratals leads.
  const deferredQ = React.useDeferredValue(q)
  const shown = React.useMemo(() => {
    const needle = deferredQ.trim().toLowerCase()
    return leads
      .filter((l) => segment === ALL || l.segment === segment)
      .filter((l) => status === ALL || l.status === status)
      .filter((l) => city === ALL || l.city === city)
      .filter((l) => score === "all" || (score === "high" ? l.score >= 70 : score === "mid" ? l.score >= 40 && l.score < 70 : l.score < 40))
      .filter((l) => !needle || [l.name, l.email, l.gym, l.city, l.instagram, l.title, ...l.specialties].some((v) => v?.toLowerCase().includes(needle)))
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "sv"))
  }, [leads, deferredQ, segment, status, city, score])

  const queued = logs.filter((l) => l.status === "queued" || l.status === "sending")
  // v55: utskick som väntar på granskning och leads som inte är granskade.
  const toApprove = logs.filter((l) => l.status === "pending_approval").length
  const toReview = leads.filter(needsReview).length
  // v93: nyckeltal och segmenträkning räknas en gång per lead-lista, inte vid varje tangenttryckning.
  const stats = React.useMemo(() => {
    const bySegment = new Map<string, number>()
    let verified = 0, contacted = 0, meetings = 0, customers = 0
    for (const l of leads) {
      bySegment.set(l.segment, (bySegment.get(l.segment) ?? 0) + 1)
      if (l.email && l.emailVerified === true) verified++
      if (l.lastEmailedAt || l.lastContactedAt || ["emailed", "replied", "meeting", "customer"].includes(l.status)) contacted++
      if (l.status === "meeting" || l.meetingAt || l.status === "customer") meetings++
      if (l.status === "customer") customers++
    }
    return { kpi: { total: leads.length, verified, contacted, meetings, customers }, bySegment, ids: new Set(leads.map((l) => l.id)) }
  }, [leads])

  // Kön drivs medan panelen är öppen: ett steg (högst ett mejl) var 30:e sekund när något väntar.
  // Ett schemalagt jobb mot /api/crm/queue gör samma sak när ingen har panelen öppen.
  const runQueue = React.useCallback(async (manual = false) => {
    try {
      const r = await crm<{ result: { sent: number; cancelled: number; idle?: string; error?: string }; logs: EmailLog[]; leads?: Lead[] }>("queue.run")
      setBoot((b) => (b ? { ...b, logs: r.logs, leads: r.leads ?? b.leads } : b))
      if (r.result.sent) toast.success("Ett mejl skickades")
      else if (manual) {
        const why: Record<string, string> = { not_configured: "Avsändaren är inte konfigurerad på servern", empty: "Inget i kön är dags än", gap: "Väntar – pausen mellan två mejl har inte gått", daily_cap: "Dagens tak är nått" }
        toast.info(r.result.error ?? why[r.result.idle ?? ""] ?? "Inget skickades")
      }
    } catch (e) {
      if (manual) toast.error(e instanceof ApiError ? e.message : "Kön kunde inte köras")
    }
  }, [])
  const hasQueue = queued.length > 0
  const senderOn = boot?.config.sender ?? false
  React.useEffect(() => {
    if (!hasQueue || !senderOn) return
    const id = window.setInterval(() => void runQueue(), 30_000)
    return () => window.clearInterval(id)
  }, [hasQueue, senderOn, runQueue])

  // v54: berikningsmotorn – en lead i taget (knappen per rad) eller alla väntande i omgångar.
  const [batch, setBatch] = React.useState<{ done: number; total: number } | null>(null)
  const enrichOne = React.useCallback(
    async (id: string) => {
      setLeads((ls) => ls.map((l) => (l.id === id ? { ...l, enrichmentStatus: "running" as const } : l)))
      try {
        const { lead } = await crm<{ lead: Lead }>("enrich.run", { id })
        upsert(lead)
        toast.success(`${lead.name}: ${COMPANY_TYPE_LABEL[lead.companyType]}`, { description: lead.enrichment?.summary })
      } catch (e) {
        setLeads((ls) => ls.map((l) => (l.id === id ? { ...l, enrichmentStatus: "failed" as const } : l)))
        toast.error(e instanceof ApiError ? e.message : "Berikningen misslyckades")
      }
    },
    [setLeads, upsert]
  )
  const pendingCount = leads.filter((l) => !l.companyTypeManual && l.enrichmentStatus === "pending").length
  const enrichAll = async () => {
    const total = pendingCount
    if (!total) return
    setBatch({ done: 0, total })
    let done = 0
    try {
      for (let round = 0; round < 200; round++) {
        // De som körs nu sveper i tabellen.
        setLeads((ls) => {
          const next = new Set(ls.filter((l) => !l.companyTypeManual && l.enrichmentStatus === "pending").slice(0, 3).map((l) => l.id))
          return ls.map((l) => (next.has(l.id) ? { ...l, enrichmentStatus: "running" as const } : l))
        })
        const r = await crm<{ leads: Lead[]; remaining: number }>("enrich.batch", { limit: 3 })
        for (const lead of r.leads) upsert(lead)
        done += r.leads.length
        setBatch({ done, total: Math.max(total, done + r.remaining) })
        if (!r.remaining || !r.leads.length) break
      }
      toast.success(`${done} leads berikade`, { description: "Bolagsform och roll är satta – och rätt mallar låsta." })
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Berikningen avbröts")
    } finally {
      setBatch(null)
      refreshLeads().catch(() => {})
    }
  }

  /** Ändra flera leads på en gång – visas direkt, rullas tillbaka vid fel. */
  const bulk = async (ids: string[], patch: { status?: Status; legalBasis?: LegalBasis; segment?: Segment; companyForm?: CompanyForm }) => {
    const before = leads
    setLeads((ls) => ls.map((l) => (ids.includes(l.id) ? { ...l, ...patch } : l)))
    try {
      const { leads: saved } = await crm<{ leads: Lead[] }>("lead.bulk", { ids, patch })
      setLeads((ls) => ls.map((l) => saved.find((s) => s.id === l.id) ?? l))
    } catch (e) {
      setLeads(() => before)
      toast.error(e instanceof ApiError ? e.message : "Kunde inte spara")
    }
  }

  if (failed !== null)
    return (
      <EmptyState
        icon={X}
        title="CRM:et kunde inte laddas"
        text={/migrationen/i.test(failed) ? failed : `${failed} Ladda om sidan. Fortsätter det: kontrollera att alla CRM-migrationer (v47, v49, v50, v53) är körda och att ditt konto är administratör.`}
        data-testid="crm-failed"
      />
    )
  if (!boot) return <Skeleton />

  const kpi = stats.kpi
  const allShownSelected = shown.length > 0 && shown.every((l) => selected.has(l.id))
  const selectedIds = [...selected].filter((id) => stats.ids.has(id))
  const filtered = q || segment !== ALL || status !== ALL || score !== "all" || city !== ALL

  return (
    <div className="space-y-6" data-testid="crm">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Leads</h1>
          <p className="text-sm text-muted-foreground">Personliga tränare i Sverige – frilans, influencers och gymkedjor.</p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
          {(pendingCount > 0 || batch) && (
            <Button variant="outline" onClick={() => void enrichAll()} disabled={Boolean(batch)} className={cn("relative col-span-2 overflow-hidden", batch && "enrich-sweep")} data-testid="enrich-all">
              <Sparkles className={cn(batch && "animate-pulse text-primary")} />
              {batch ? `Berikar ${batch.done}/${batch.total}` : `Auto-berika nya (${pendingCount})`}
            </Button>
          )}
          <Button variant="outline" onClick={() => setProspecting(true)} data-testid="open-prospect">
            <Radar /> Hitta PT:er
          </Button>
          <Button variant="outline" onClick={() => setEditingTemplates(true)} data-testid="open-templates">
            <FilePen /> Mallar
          </Button>
          <Button onClick={() => setAdding(true)} className="order-first col-span-2 h-11 sm:order-none sm:h-9" data-testid="open-add">
            <Plus /> Lägg till leads
          </Button>
        </div>
      </div>

      {job && (job.status === "running" || job.state.found.length > 0) && <ProspectBanner job={job} onOpen={() => setProspecting(true)} />}
      {batch && (
        <div className="rise-in space-y-1.5 rounded-2xl border border-primary/30 bg-primary/[0.05] p-3" role="status" aria-live="polite" data-testid="enrich-progress">
          <p className="flex items-center gap-2 text-sm font-medium">
            <Sparkles className="size-4 animate-pulse text-primary" aria-hidden /> Auto-berikning: {batch.done} av {batch.total} – webbplatser, företagsregister och Bolagsverket
          </p>
          <span className="block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
            <span className="block h-full origin-left rounded-full bg-primary transition-transform duration-500 ease-[var(--ease-out-soft)]" style={{ transform: `scaleX(${batch.total ? batch.done / batch.total : 0})` }} />
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 lg:grid-cols-5" data-testid="kpis">
        <Kpi icon={Users} label="Leads totalt" value={kpi.total} />
        <Kpi icon={ShieldCheck} label="Verifierade e-postadresser" value={kpi.verified} of={kpi.total} />
        <Kpi icon={MailCheck} label="Kontaktade" value={kpi.contacted} of={kpi.total} />
        <Kpi icon={PhoneCall} label="Bokade samtal" value={kpi.meetings} of={kpi.contacted} />
        <Kpi icon={CheckCheck} label="Konverterade PT:er" value={kpi.customers} of={kpi.total} accent className="col-span-2 sm:col-span-1" />
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-auto sm:min-w-48 sm:flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Sök namn, e-post, gym, ort …" className="pl-9" aria-label="Sök bland leads" data-testid="crm-search" />
          </div>
          <Select value={status} onValueChange={(v) => setStatus(v as Status | typeof ALL)}>
            <SelectTrigger className="min-w-0 flex-1 px-2.5 text-xs sm:w-44 sm:flex-none sm:px-3 sm:text-sm" aria-label="Filtrera på status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Alla statusar</SelectItem>
              {STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {STATUS_LABEL[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={score} onValueChange={(v) => setScore(v as ScoreFilter)}>
            <SelectTrigger className="min-w-0 flex-1 px-2.5 text-xs sm:w-40 sm:flex-none sm:px-3 sm:text-sm" aria-label="Filtrera på lead score">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Alla poäng</SelectItem>
              <SelectItem value="high">Hög (70–100)</SelectItem>
              <SelectItem value="mid">Medel (40–69)</SelectItem>
              <SelectItem value="low">Låg (under 40)</SelectItem>
            </SelectContent>
          </Select>
          <Select value={city} onValueChange={setCity}>
            <SelectTrigger className="min-w-0 flex-1 px-2.5 text-xs sm:w-40 sm:flex-none sm:px-3 sm:text-sm" aria-label="Filtrera på ort">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Alla orter</SelectItem>
              {cities.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex w-full rounded-lg border border-border/70 p-0.5 sm:ml-auto sm:w-auto" role="tablist" aria-label="Vy">
            {(
              [
                ["review", ScanSearch, `Granska${toReview ? ` (${toReview})` : ""}`],
                ["today", Flame, "Att göra"],
                ["list", LayoutList, "Lista"],
                ["kanban", SquareKanban, "Pipeline"],
                ["queue", Send, toApprove ? `Utskick (${toApprove} att granska)` : `Utskick${queued.length ? ` (${queued.length})` : ""}`],
                ["stats", BarChart3, "Statistik"],
              ] as const
            ).map(([key, Icon, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={view === key}
                onClick={() => setView(key)}
                data-testid={`view-${key}`}
                aria-label={label}
                className={cn("flex h-9 flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 text-sm font-medium transition-colors duration-200 sm:h-8 sm:flex-none", view === key ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                <Icon className="size-4" /> <span className="hidden sm:inline">{label}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="-mx-4 flex [scrollbar-width:none] items-center gap-1.5 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0" role="group" aria-label="Segment">
          <Chip active={segment === ALL} onClick={() => setSegment(ALL)}>
            Alla <Count n={leads.length} />
          </Chip>
          {SEGMENTS.map((s) => (
            <Chip key={s} active={segment === s} onClick={() => setSegment(s)} testId={`seg-${s}`}>
              {s === "gym_chain" ? "SATS / Nordic Wellness m.fl." : SEGMENT_LABEL[s]} <Count n={stats.bySegment.get(s) ?? 0} />
            </Chip>
          ))}
          {filtered && (
            <button
              type="button"
              className="ml-1 shrink-0 whitespace-nowrap text-xs text-muted-foreground underline-offset-4 hover:underline"
              onClick={() => {
                setQ("")
                setSegment(ALL)
                setStatus(ALL)
                setScore("all")
                setCity(ALL)
              }}
            >
              Rensa filter
            </button>
          )}
        </div>
      </div>

      {selectedIds.length > 0 && view !== "queue" && (
        <div className="rise-in sticky top-[calc(3.5rem+var(--safe-top)+0.5rem)] z-20 flex flex-wrap items-center gap-2 rounded-2xl border border-primary/30 bg-card p-2 pl-4 shadow-float" data-testid="bulk-bar">
          <span className="w-full text-sm font-medium sm:w-auto">{selectedIds.length} valda</span>
          <Select value="" onValueChange={(v) => void bulk(selectedIds, { status: v as Status })}>
            <SelectTrigger className="h-8 min-w-0 flex-1 sm:w-40 sm:flex-none" aria-label="Sätt status på valda">
              <SelectValue placeholder="Sätt status" />
            </SelectTrigger>
            <SelectContent>
              {STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {STATUS_LABEL[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value="" onValueChange={(v) => void bulk(selectedIds, { companyForm: v as CompanyForm })}>
            <SelectTrigger className="h-8 min-w-0 flex-1 sm:w-40 sm:flex-none" aria-label="Sätt bolagsform på valda" data-testid="bulk-company-form">
              <SelectValue placeholder="Bolagsform" />
            </SelectTrigger>
            <SelectContent>
              {COMPANY_FORMS.map((f) => (
                <SelectItem key={f} value={f}>
                  {COMPANY_FORM_LABEL[f]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value="" onValueChange={(v) => void bulk(selectedIds, { legalBasis: v as LegalBasis })}>
            <SelectTrigger className="h-8 min-w-0 flex-1 sm:w-44 sm:flex-none" aria-label="Sätt rättslig grund på valda" data-testid="bulk-legal">
              <SelectValue placeholder="Rättslig grund" />
            </SelectTrigger>
            <SelectContent>
              {LEGAL_BASES.map((b) => (
                <SelectItem key={b} value={b}>
                  {LEGAL_LABEL[b]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
            <Button size="sm" className="flex-1 sm:flex-none" onClick={() => setOutreach(selectedIds)} data-testid="bulk-outreach">
              <Mail /> <span className="sm:hidden">Granska &amp; schemalägg</span><span className="hidden sm:inline">Förhandsgranska &amp; schemalägg utskick</span>
            </Button>
            <Button size="icon-sm" variant="ghost" aria-label="Avmarkera alla" onClick={() => setSelected(new Set())}>
              <X />
            </Button>
          </div>
        </div>
      )}

      {view === "review" && <ReviewQueue leads={leads} onSaved={upsert} onOpen={setOpenId} />}
      {view === "queue" && <EmailReview logs={logs} leads={leads} templates={boot.templates} onChange={(next) => setBoot((b) => (b ? { ...b, logs: next } : b))} />}
      {view === "today" && <TodayView leads={leads} logs={logs} activities={activities} onOpen={setOpenId} onEmail={(ids) => setOutreach(ids)} />}
      {view === "stats" && <StatsView leads={leads} logs={logs} activities={activities} templates={boot.templates} />}
      {view === "list" && <TodayView compact leads={leads} logs={logs} activities={activities} onOpen={setOpenId} onEmail={(ids) => setOutreach(ids)} onShowAll={() => setView("today")} />}
      {view === "list" && (
        <LeadTable
          key={`${deferredQ}|${segment}|${status}|${city}|${score}`}
          leads={shown}
          selected={selected}
          onToggle={toggle}
          allSelected={allShownSelected}
          onToggleAll={() => setSelected(allShownSelected ? new Set() : new Set(shown.map((l) => l.id)))}
          onOpen={setOpenId}
          onEnrich={enrichOne}
          empty={
            leads.length === 0 ? (
              <EmptyState icon={Inbox} title="Inga leads än" text="Börja med en PT:s webbplats – parsern föreslår kontaktuppgifterna och du granskar dem." action={<Button onClick={() => setAdding(true)}><Plus /> Lägg till leads</Button>} />
            ) : (
              <EmptyState compact icon={Search} title="Inga leads matchar filtren" text="Prova att ta bort ett filter." />
            )
          }
        />
      )}
      {view === "kanban" && <Kanban leads={shown} onOpen={setOpenId} onMove={(id, to) => void bulk([id], { status: to })} />}
      {view === "queue" && (
        <QueuePanel
          logs={logs}
          leads={leads}
          config={boot.config}
          suppressed={boot.suppressed}
          due={hasQueue}
          onRun={() => void runQueue(true)}
          onOpen={setOpenId}
          onCancel={async (id) => {
            try {
              await crm("queue.cancel", { id })
              setBoot((b) => (b ? { ...b, logs: b.logs.map((l) => (l.id === id ? { ...l, status: "cancelled" as const } : l)) } : b))
            } catch (e) {
              toast.error(e instanceof ApiError ? e.message : "Kunde inte avbryta")
            }
          }}
        />
      )}

      <LeadDrawer
        lead={leads.find((l) => l.id === openId) ?? null}
        onClose={() => setOpenId(null)}
        onSaved={upsert}
        onDeleted={(id) => {
          setLeads((ls) => ls.filter((l) => l.id !== id))
          setOpenId(null)
        }}
        senderName={boot.config.senderName}
        onActivity={(a, cancelled) =>
          setBoot((b) =>
            b
              ? {
                  ...b,
                  activities: [a, ...b.activities],
                  logs: cancelled ? b.logs.map((l) => (l.leadId === a.leadId && l.status === "queued" ? { ...l, status: "cancelled" as const } : l)) : b.logs,
                }
              : b
          )
        }
      />
      <AddLeadDialog
        open={adding}
        onOpenChange={setAdding}
        searchEnabled={boot.config.search}
        instagramEnabled={boot.config.instagram}
        onCreated={(lead) => {
          upsert(lead)
          setOpenId(lead.id)
        }}
        onImported={(created) => setLeads((ls) => [...created, ...ls])}
        onDuplicate={(lead) => {
          upsert(lead)
          setOpenId(lead.id)
        }}
      />
      <OutreachDialog
        open={Boolean(outreach)}
        onOpenChange={(o) => !o && setOutreach(null)}
        leadIds={outreach ?? []}
        templates={boot.templates}
        onScheduled={(created) => {
          setBoot((b) => (b ? { ...b, logs: [...created, ...b.logs] } : b))
          setSelected(new Set())
          setView("queue")
        }}
      />
      <ProspectDialog
        open={prospecting}
        onOpenChange={setProspecting}
        enabled={boot.config.instagram}
        job={job}
        setJob={setJob}
        onOpenLead={(id) => {
          setProspecting(false)
          if (leads.some((l) => l.id === id)) setOpenId(id)
          else refreshLeads().then(() => setOpenId(id)).catch(() => {})
        }}
      />
      <TemplatesDialog open={editingTemplates} onOpenChange={setEditingTemplates} templates={boot.templates} onChange={(templates) => setBoot((b) => (b ? { ...b, templates } : b))} />
    </div>
  )
}

function Skeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Laddar leads">
      <div className="h-10 w-48 rounded-xl skeleton" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-24 rounded-2xl skeleton" />
        ))}
      </div>
      <div className="h-96 rounded-2xl skeleton" />
    </div>
  )
}

function Kpi({ icon: Icon, label, value, of, accent, className }: { icon: typeof Users; label: string; value: number; of?: number; accent?: boolean; className?: string }) {
  return (
    <div className={cn("rounded-2xl border bg-card p-3 shadow-card sm:p-4", accent ? "border-primary/30" : "border-border/70", className)}>
      <p className="flex items-center gap-1.5 truncate text-xs font-medium text-muted-foreground">
        <Icon className="size-3.5 shrink-0 text-primary" aria-hidden /> <span className="truncate">{label}</span>
      </p>
      <p className="mt-1.5 flex items-baseline gap-2 sm:mt-2">
        <AnimatedNumber value={value} className={cn("text-2xl font-bold tracking-tight tabular sm:text-3xl", accent && "text-primary")} />
        {of !== undefined && of > 0 && <span className="text-xs text-muted-foreground tabular">{Math.round((value / of) * 100)} %</span>}
      </p>
    </div>
  )
}

function Chip({ active, onClick, children, testId }: { active: boolean; onClick: () => void; children: React.ReactNode; testId?: string }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      data-testid={testId}
      className={cn("flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-sm font-medium transition-[background-color,border-color,color,scale] duration-200 active:scale-95", active ? "border-primary bg-primary/10 text-primary" : "border-border/70 text-muted-foreground hover:text-foreground")}
    >
      {children}
    </button>
  )
}
const Count = ({ n }: { n: number }) => <span className="text-xs tabular opacity-70">{n}</span>

// ---------------------------------------------------------------- lista ---
/** v93: true från sm (640 px) – bara en layout (kort eller tabell) monteras åt gången. */
const DESKTOP = "(min-width: 640px)"
function useIsDesktop() {
  return React.useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(DESKTOP)
      mq.addEventListener("change", cb)
      return () => mq.removeEventListener("change", cb)
    },
    () => window.matchMedia(DESKTOP).matches,
    () => true
  )
}

/** v93: så många rader ritas först – resten med "Visa fler" (hundratals rader gjorde sökningen seg). */
const PAGE = 60

/** Initialer i en färgad cirkel – färgen följer namnet, så samma lead känns igen. */
function LeadAvatar({ name }: { name: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("")
  let h = 0
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 360
  return (
    <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-full text-xs font-semibold" style={{ background: `oklch(0.62 0.12 ${h} / 0.16)`, color: `oklch(0.72 0.13 ${h})` }}>
      {initials || "?"}
    </span>
  )
}

type RowProps = { lead: Lead; selected: boolean; onToggle: (id: string) => void; onOpen: (id: string) => void; onEnrich?: (id: string) => void }

const LeadCard = React.memo(function LeadCard({ lead: l, selected, onToggle, onOpen }: RowProps) {
  return (
    <li data-testid="lead-card" data-selected={selected || undefined} className={cn("flex items-start gap-3 px-4 py-3 transition-colors", selected && "bg-primary/[0.06]")}>
      <Checkbox className="mt-2.5" checked={selected} onCheckedChange={() => onToggle(l.id)} aria-label={`Markera ${l.name}`} />
      <button type="button" className="flex min-w-0 flex-1 gap-3 text-left outline-none" onClick={() => onOpen(l.id)}>
        <LeadAvatar name={l.name} />
        <span className="min-w-0 flex-1 space-y-1.5">
          <span className="flex items-center justify-between gap-2">
            <span className="truncate font-medium">{l.name}</span>
            <ScoreBadge score={l.score} className="shrink-0" />
          </span>
          <span className="block truncate text-xs text-muted-foreground">{[l.title, l.gym, l.city].filter(Boolean).join(" · ") || "–"}</span>
          <span className="flex flex-wrap items-center gap-1.5">
            <StatusBadge status={l.status} />
            <CompanyTypeBadge lead={l} />
            {l.email && l.emailVerified === true && <ShieldCheck className="size-3.5 text-primary" aria-label="Domänen tar emot e-post" />}
          </span>
        </span>
      </button>
    </li>
  )
})

const LeadRow = React.memo(function LeadRow({ lead: l, selected, onToggle, onOpen, onEnrich }: RowProps) {
  return (
    <tr
      data-testid="lead-row"
      data-selected={selected || undefined}
      onClick={() => onOpen(l.id)}
      className={cn("group/row cursor-pointer border-b border-border/40 transition-colors duration-150 last:border-0 hover:bg-muted/40", selected && "bg-primary/[0.06] hover:bg-primary/[0.09]")}
    >
      <td className="py-2.5 pl-4" onClick={(e) => e.stopPropagation()}>
        <Checkbox checked={selected} onCheckedChange={() => onToggle(l.id)} aria-label={`Markera ${l.name}`} />
      </td>
      <td className="py-2.5 pr-3">
        <span className="flex items-center gap-3">
          <LeadAvatar name={l.name} />
          <span className="min-w-0">
            <button type="button" className="block max-w-[16rem] truncate text-left font-medium outline-none group-hover/row:text-primary focus-visible:underline" onClick={(e) => (e.stopPropagation(), onOpen(l.id))}>
              {l.name}
            </button>
            <span className="block max-w-[16rem] truncate text-xs text-muted-foreground">{[l.title, l.gym, l.city].filter(Boolean).join(" · ") || "–"}</span>
          </span>
        </span>
      </td>
      <td className="py-2.5 pr-3">
        <span className="flex items-center gap-1.5">
          <CompanyTypeBadge lead={l} />
          <SegmentBadge segment={l.segment} />
        </span>
      </td>
      <td className="py-2.5 pr-3">
        {l.email ? (
          <span className="flex max-w-[15rem] items-center gap-1.5">
            <span className="truncate">{l.email}</span>
            {l.emailVerified === true && <ShieldCheck className="size-3.5 shrink-0 text-primary" aria-label="Domänen tar emot e-post" />}
            {l.emailVerified === false && <X className="size-3.5 shrink-0 text-destructive" aria-label="Domänen tar inte emot e-post" />}
          </span>
        ) : (
          <span className="text-muted-foreground">{l.instagram ? `@${l.instagram}` : (l.phone ?? "–")}</span>
        )}
        {l.legalBasis === "unknown" && l.email && <span className="block text-[11px] text-warning">{l.companyForm === "unknown" ? "Bolagsform inte bedömd" : "Rättslig grund inte bedömd"}</span>}
      </td>
      <td className="py-2.5 pr-3">
        <StatusBadge status={l.status} />
      </td>
      <td className="py-2.5 pr-3">
        <ScoreBadge score={l.score} className="justify-end" />
      </td>
      <td className="py-2.5 pr-4" onClick={(e) => e.stopPropagation()}>
        {onEnrich && !l.companyTypeManual && (
          <button
            type="button"
            onClick={() => onEnrich(l.id)}
            disabled={l.enrichmentStatus === "running"}
            aria-label={`Auto-berika ${l.name}`}
            title="Auto-berika: bolagsform och roll"
            className="flex size-8 items-center justify-center rounded-lg text-muted-foreground opacity-60 transition-[background-color,color,transform,opacity] duration-200 group-hover/row:opacity-100 hover:bg-primary/10 hover:text-primary active:scale-90 disabled:text-primary disabled:opacity-100"
            data-testid="row-enrich"
          >
            <Sparkles className={cn("size-4", l.enrichmentStatus === "running" && "animate-pulse")} />
          </button>
        )}
      </td>
    </tr>
  )
})

function LeadTable({ leads, selected, onToggle, allSelected, onToggleAll, onOpen, onEnrich, empty }: { leads: Lead[]; selected: Set<string>; onToggle: (id: string) => void; allSelected: boolean; onToggleAll: () => void; onOpen: (id: string) => void; onEnrich?: (id: string) => void; empty: React.ReactNode }) {
  const desktop = useIsDesktop()
  const [limit, setLimit] = React.useState(PAGE)
  if (leads.length === 0) return <>{empty}</>
  const visible = leads.slice(0, limit)
  const rest = leads.length - visible.length
  const more = rest > 0 && (
    <div className="flex flex-col items-center gap-1 border-t border-border/50 px-4 py-3 sm:flex-row sm:justify-between" data-testid="lead-more">
      <span className="text-xs text-muted-foreground tabular">
        Visar {visible.length} av {leads.length}
      </span>
      <Button variant="ghost" size="sm" onClick={() => setLimit((n) => n + PAGE * 2)} data-testid="lead-show-more">
        Visa fler ({Math.min(rest, PAGE * 2)})
      </Button>
    </div>
  )
  // Telefon: ett kort per lead i stället för en tabell som måste scrollas i sidled.
  if (!desktop)
    return (
      <ul className="divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card" data-testid="lead-cards">
        <li className="flex items-center gap-3 px-4 py-2.5 text-xs text-muted-foreground">
          <Checkbox checked={allSelected} onCheckedChange={onToggleAll} aria-label="Markera alla som visas" />
          {leads.length} leads
        </li>
        {visible.map((l) => (
          <LeadCard key={l.id} lead={l} selected={selected.has(l.id)} onToggle={onToggle} onOpen={onOpen} />
        ))}
        {more && <li>{more}</li>}
      </ul>
    )
  return (
    <div className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm" data-testid="lead-table">
          <thead>
            <tr className="border-b border-border/70 bg-muted/30 text-left text-[11px] tracking-wide text-muted-foreground uppercase">
              <th className="w-10 py-2.5 pl-4">
                <Checkbox checked={allSelected} onCheckedChange={onToggleAll} aria-label="Markera alla som visas" />
              </th>
              <th className="py-2.5 pr-3 font-medium">Namn</th>
              <th className="py-2.5 pr-3 font-medium">Bolag &amp; roll</th>
              <th className="py-2.5 pr-3 font-medium">Kontakt</th>
              <th className="py-2.5 pr-3 font-medium">Status</th>
              <th className="py-2.5 pr-3 text-right font-medium">Score</th>
              <th className="w-12 py-2.5 pr-4">
                <span className="sr-only">Auto-berika</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((l) => (
              <LeadRow key={l.id} lead={l} selected={selected.has(l.id)} onToggle={onToggle} onOpen={onOpen} onEnrich={onEnrich} />
            ))}
          </tbody>
        </table>
      </div>
      {more}
    </div>
  )
}

// --------------------------------------------------------------- kanban ---
function Kanban({ leads, onOpen, onMove }: { leads: Lead[]; onOpen: (id: string) => void; onMove: (id: string, to: Status) => void }) {
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    const lead = leads.find((l) => l.id === active.id)
    if (lead && over && STATUSES.includes(over.id as Status) && lead.status !== over.id) onMove(lead.id, over.id as Status)
  }
  return (
    <DndContext sensors={sensors} onDragStart={() => navigator.vibrate?.(10)} onDragEnd={onDragEnd}>
      <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6">
        <div className="grid min-w-[1360px] grid-cols-7 gap-3" data-testid="kanban">
          {STATUSES.map((s) => (
            <Column key={s} status={s} leads={leads.filter((l) => l.status === s)} onOpen={onOpen} />
          ))}
        </div>
      </div>
    </DndContext>
  )
}

function Column({ status, leads, onOpen }: { status: Status; leads: Lead[]; onOpen: (id: string) => void }) {
  const { setNodeRef, isOver } = useDroppable({ id: status })
  return (
    <section ref={setNodeRef} data-testid={`col-${status}`} aria-label={STATUS_LABEL[status]} className={cn("flex min-h-64 flex-col gap-2 rounded-2xl border p-2 transition-colors duration-200", isOver ? "border-primary/60 bg-primary/[0.06]" : "border-border/70 bg-card/40")}>
      <h3 className="flex items-center justify-between px-1.5 pt-1 text-xs font-semibold">
        {STATUS_LABEL[status]} <span className="font-normal text-muted-foreground tabular">{leads.length}</span>
      </h3>
      {leads.map((l) => (
        <Card key={l.id} lead={l} onOpen={onOpen} />
      ))}
      {leads.length === 0 && <p className="px-1.5 py-6 text-center text-xs text-muted-foreground">Dra hit</p>}
    </section>
  )
}

function Card({ lead, onOpen }: { lead: Lead; onOpen: (id: string) => void }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, isDragging } = useDraggable({ id: lead.id })
  return (
    <article
      ref={setNodeRef}
      data-testid="kanban-card"
      style={{ transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined }}
      className={cn("rounded-xl border border-border/70 bg-card p-2.5 text-left shadow-card transition-[box-shadow,scale] duration-200", isDragging && "relative z-30 scale-[1.03] shadow-float ring-2 ring-primary/40")}
    >
      <div className="flex items-start gap-1.5">
        <button type="button" onClick={() => onOpen(lead.id)} className="min-w-0 flex-1 text-left outline-none focus-visible:underline">
          <span className="block truncate text-sm font-medium">{lead.name}</span>
          <span className="block truncate text-xs text-muted-foreground">{[lead.gym, lead.city].filter(Boolean).join(" · ") || SEGMENT_LABEL[lead.segment]}</span>
        </button>
        <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners} aria-label={`Flytta ${lead.name}`} className="-mt-0.5 -mr-1 flex size-7 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground hover:bg-muted active:cursor-grabbing">
          <GripVertical className="size-4" />
        </button>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5">
          <CompanyTypeBadge lead={lead} />
          <SegmentBadge segment={lead.segment} />
        </span>
        <ScoreBadge score={lead.score} />
      </div>
    </article>
  )
}

// ------------------------------------------------------------------ kö ---
function QueuePanel({ logs, leads, config, suppressed, due, onRun, onCancel, onOpen }: { logs: EmailLog[]; leads: Lead[]; config: Config; suppressed: number; due: boolean; onRun: () => void; onCancel: (id: string) => void; onOpen: (id: string) => void }) {
  const queue = config.queue
  return (
    <div className="space-y-4" data-testid="queue">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card p-4 shadow-card">
        <div className="min-w-0 text-sm">
          <p className="font-medium">Utskickskö</p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Ett mejl i taget, minst {queue.minGapSeconds} s emellan, högst {queue.dailyCap} per dygn, vardagar kl. {queue.windowStartHour}–{queue.windowEndHour}. Kön går medan den här sidan är öppen
            {config.sender ? "" : " – men avsändaren är inte konfigurerad på servern, så inget skickas än"}. {suppressed > 0 && `${suppressed} adresser är spärrade (avregistrerade eller studsade).`}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={onRun} disabled={!due || !config.sender} data-testid="queue-run">
          <RefreshCw /> Kör kön nu
        </Button>
      </div>
      {logs.length === 0 ? (
        <EmptyState icon={Send} title="Inga utskick än" text="Markera leads i listan och välj Förhandsgranska & schemalägg utskick." />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border/70 bg-card shadow-card">
          <ul className="divide-y divide-border/50" data-testid="queue-list">
            {logs.map((l) => {
              const lead = leads.find((x) => x.id === l.leadId)
              return (
                <li key={l.id} className="flex items-center gap-3 px-4 py-3 text-sm" data-status={l.status}>
                  <span className="min-w-0 flex-1">
                    <button type="button" className="block max-w-full truncate text-left font-medium outline-none focus-visible:underline" onClick={() => lead && onOpen(lead.id)}>
                      {lead?.name ?? l.toEmail}
                    </button>
                    <span className="block truncate text-xs text-muted-foreground">{l.subject}</span>
                    {l.error && l.status !== "cancelled" && <span className="block truncate text-xs text-destructive">{l.error}</span>}
                  </span>
                  <span className="shrink-0 text-right">
                    <EmailStatusText status={l.status} />
                    <span className="block text-[11px] text-muted-foreground tabular">{l.status === "queued" ? `planerat ${fmtDateTime(l.scheduledAt)}` : l.deliveredAt ? `levererat ${fmtDateTime(l.deliveredAt)}` : l.sentAt ? `skickat ${fmtDateTime(l.sentAt)}` : fmtDate(l.scheduledAt)}</span>
                  </span>
                  {l.status === "queued" ? (
                    <Button size="icon-sm" variant="ghost" aria-label={`Avbryt mejlet till ${lead?.name ?? l.toEmail}`} onClick={() => onCancel(l.id)}>
                      <X />
                    </Button>
                  ) : (
                    <span className="w-8" />
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </div>
  )
}
