"use client"

import { Activity, AlertCircle, CalendarClock, CalendarDays, CheckCheck, ChevronRight, MessageSquare, Users, ShoppingBag } from "lucide-react"
import Link from "next/link"
import * as React from "react"
import { toast } from "sonner"

import { RequestsPanel } from "@/components/calendar/requests-panel"
import { ExistingClientBadge, InviteExistingClientButton, PtInvitesCard } from "@/components/pt/pt-invites"
import { useUnreadCount } from "@/components/chat/chat-thread"
import { ClientStatusBadge, EmptyState, PageHeader, PersonAvatar, StatTile } from "@/components/common"
import { formatSek } from "@/lib/money"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { FillBar } from "@/components/motion"
import { AdherenceDialog, TileButton, UpcomingDialog, useUpcoming } from "@/components/pt/kpi-dialogs"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { adherence, lastCompleted, nextPlanned, workoutsFor } from "@/lib/data/selectors"
import { useAppData } from "@/lib/data/store"
import { useT } from "@/lib/i18n/provider"
import { PtStatusRow } from "@/components/pt-onboarding/status-row"
import { ActivationGate } from "@/components/pt/activation-checklist"
import { greeting } from "@/lib/greeting"
import { firstName } from "@/lib/names"
import { useDayPart } from "@/hooks/use-day-part"
import { addDays, formatShort, relativeDay, todayISO } from "@/lib/date"
import type { ClientStatus } from "@/types/domain"

type Filter = "all" | ClientStatus

export default function PtOverviewPage() {
  const { data, me } = useAppData()
  const t = useT()
  // v35: samma tidsbaserade hälsning som klientens hemskärm.
  const part = useDayPart()
  // Direkt efter onboardingen (v22): /pt?valkommen=1.
  React.useEffect(() => {
    if (new URLSearchParams(window.location.search).get("valkommen") !== "1") return
    // v76: bara en hälsning – det som återstår visas i statusraden.
    toast.success(t("ptOnboarding.welcome", { name: firstName(me.name) }))
    window.history.replaceState(null, "", window.location.pathname)
  }, [me.name, t])
  const [query, setQuery] = React.useState("")
  const [filter, setFilter] = React.useState<Filter>("all")
  const today = todayISO()

  const clients = data.clients.filter((c) => c.trainerId === me.id)
  const unread = useUnreadCount(me.id, clients.map((c) => c.id), me.id)

  const rows = clients
    .map((c) => {
      const ws = workoutsFor(data, c.id)
      return { client: c, last: lastCompleted(ws), next: nextPlanned(ws, today), adherence: adherence(ws, 28, today) }
    })
    .filter((r) => filter === "all" || r.client.status === filter)
    .filter((r) => r.client.name.toLowerCase().includes(query.trim().toLowerCase()))

  const weekAgo = addDays(today, -7)
  const loggedThisWeek = data.workouts.filter(
    (w) => clients.some((c) => c.id === w.clientId) && w.status === "completed" && w.date >= weekAgo
  ).length
  const activeClients = clients.filter((c) => c.status === "active")
  const avgAdherence = average(
    activeClients.map((c) => adherence(workoutsFor(data, c.id), 28, today)).filter((v): v is number => v !== null)
  )

  const [kpi, setKpi] = React.useState<"sessions" | "adherence" | null>(null)
  const upcoming = useUpcoming(clients)

  // "Behöver uppmärksamhet": det PT:n ska agera på idag.
  const attention = [
    ...clients
      .filter((c) => c.status === "pending")
      .map((c) => ({ id: `p-${c.id}`, clientId: c.id, text: `${c.name} vill börja träna med dig`, kind: "Ny klient" })),
    ...activeClients
      .filter((c) => {
        const last = lastCompleted(workoutsFor(data, c.id))
        return !last || last.date < addDays(today, -7)
      })
      .map((c) => ({ id: `i-${c.id}`, clientId: c.id, text: `${c.name} har inte loggat på över en vecka`, kind: "Inaktiv" })),
    ...data.workouts
      .filter((w) => clients.some((c) => c.id === w.clientId) && w.clientComment && w.date >= weekAgo)
      .map((w) => ({
        id: `f-${w.id}`,
        clientId: w.clientId,
        text: `Kommentar på ${w.name} (${formatShort(w.date)}): "${w.clientComment}"`,
        kind: "Feedback",
      })),
  ]


  return (
    <div className="space-y-6">
      {/* v81: aktiveringen (Stripe + minst ett paket) som checklista tills båda är klara. */}
      <ActivationGate />
      {/* v76: det som återstår efter introt – en kompakt rad i stället för långa texter. */}
      <PtStatusRow />
      <PageHeader
        title="Översikt"
        description={`${greeting(part, firstName(me.name))}${part === "day" ? "" : "!"} Så här ser det ut idag, ${formatShort(today)}`}
        actions={<InviteExistingClientButton />}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {/* v52: korten är klickbara – klientlistan, veckans pass och följsamhet över tid. */}
        <TileButton
          testId="kpi-clients"
          hint="Visa klientlistan"
          onClick={() => {
            setFilter("active")
            setQuery("")
            document.getElementById("klienter")?.scrollIntoView({ behavior: "smooth", block: "start" })
          }}
        >
          <StatTile label="Aktiva klienter" value={activeClients.length} sub={`${clients.length} totalt · visa listan`} icon={Users} />
        </TileButton>
        <TileButton testId="kpi-sessions" hint="Visa veckans pass" onClick={() => setKpi("sessions")}>
          <StatTile label="Loggade pass, 7 dagar" value={loggedThisWeek} sub={`${upcoming.rows.length} inbokade kommande 7 dagar`} icon={Activity} />
        </TileButton>
        <TileButton testId="kpi-adherence-tile" hint="Visa över tid" onClick={() => setKpi("adherence")}>
          <StatTile
            label="Snittföljsamhet, 4 v"
            value={avgAdherence === null ? "–" : `${avgAdherence} %`}
            sub="Genomförda av schemalagda · visa graf"
            icon={CalendarClock}
          />
        </TileButton>
        {/* v42: leder till inkorgen (olästa överst). */}
        <Link href="/pt/meddelanden" className="rounded-2xl outline-none transition-transform focus-visible:ring-2 focus-visible:ring-ring/50 active:scale-[0.99]" data-testid="pt-unread-tile">
          <StatTile label="Olästa meddelanden" value={unread} sub={unread > 0 ? "Tryck för att läsa och svara" : undefined} icon={MessageSquare} />
        </Link>
      </div>

      <UpcomingDialog open={kpi === "sessions"} onOpenChange={(o) => !o && setKpi(null)} clients={clients} />
      <AdherenceDialog open={kpi === "adherence"} onOpenChange={(o) => !o && setKpi(null)} clients={activeClients} />

      <div className="grid items-start gap-6 xl:grid-cols-[1fr_340px]">
        <Card className="min-w-0 scroll-mt-20" id="klienter">
          <CardHeader className="gap-4">
            <div>
              <CardTitle>Klienter</CardTitle>
              <CardDescription>Status, senaste loggade pass och följsamhet de senaste 4 veckorna.</CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                placeholder="Sök klient…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="h-9 w-full sm:w-56"
                aria-label="Sök klient"
              />
              {/* Filterknappar utan egna paneler: aria-controls skulle peka på något som inte finns. */}
              <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)}>
                <TabsList>
                  <TabsTrigger value="all" aria-controls={undefined}>Alla</TabsTrigger>
                  <TabsTrigger value="active" aria-controls={undefined}>Aktiva</TabsTrigger>
                  <TabsTrigger value="paused" aria-controls={undefined}>Pausade</TabsTrigger>
                  <TabsTrigger value="pending" aria-controls={undefined}>Nya</TabsTrigger>
                </TabsList>
              </Tabs>
            </div>
          </CardHeader>
          <CardContent className="px-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Klient</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden md:table-cell">Senaste pass</TableHead>
                  <TableHead className="hidden lg:table-cell">Nästa pass</TableHead>
                  <TableHead className="w-40">Följsamhet</TableHead>
                  <TableHead className="w-8 pr-6">
                    <span className="sr-only">Öppna</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                      Inga klienter matchar.
                    </TableCell>
                  </TableRow>
                )}
                {rows.map(({ client, last, next, adherence: adh }) => (
                  <TableRow key={client.id} className="group relative">
                    <TableCell className="pl-6">
                      <Link
                        href={`/pt/klienter/${client.id}`}
                        className="flex items-center gap-3 after:absolute after:inset-0 focus-visible:outline-none"
                      >
                        <PersonAvatar name={client.name} src={client.avatarUrl} className="size-8" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-medium">
                            {client.name}
                            {data.relationships.some((r) => r.clientId === client.id && r.trainerId === me.id && r.acquisition === "EXISTING_CLIENT") && (
                              <ExistingClientBadge />
                            )}
                          </div>
                          <div className="max-w-56 truncate text-xs text-muted-foreground">{client.goal}</div>
                        </div>
                      </Link>
                    </TableCell>
                    <TableCell>
                      <ClientStatusBadge status={client.status} />
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      {last ? (
                        <div className="text-sm">
                          {last.name}
                          <div className="text-xs text-muted-foreground">{relativeDay(last.date, today)}</div>
                        </div>
                      ) : (
                        <span className="text-sm text-muted-foreground">–</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden text-sm lg:table-cell">
                      {next ? `${next.name}, ${relativeDay(next.date, today)}` : <span className="text-muted-foreground">Inget planerat</span>}
                    </TableCell>
                    <TableCell>
                      {adh === null ? (
                        <span className="text-sm text-muted-foreground">–</span>
                      ) : (
                        <div className="flex items-center gap-2">
                          <FillBar value={adh} className="h-1.5 w-full min-w-16" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={adh} aria-label={`Följsamhet ${adh} procent`} />
                          <span className="w-10 text-right text-xs tabular">{adh} %</span>
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="pr-6">
                      <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>

        {/* v99: det PT:n ska agera på först – förfrågningar, sedan uppmärksamhet; koder och köp under. */}
        <div className="space-y-6">
          <Card>
            <CardContent className="space-y-3">
              <RequestsPanel compact />
              <Button asChild variant="outline" size="sm" className="w-full">
                <Link href="/pt/kalender">
                  <CalendarDays /> Öppna kalendern
                </Link>
              </Button>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <AlertCircle className="size-4" /> Behöver uppmärksamhet
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {attention.length === 0 && <EmptyState compact tone="done" icon={CheckCheck} title="Allt lugnt just nu" text="Inga klienter väntar på svar eller klarmarkering." />}
              {attention.map((a) => (
                <Link
                  key={a.id}
                  href={`/pt/klienter/${a.clientId}`}
                  className="block rounded-lg border p-3 text-sm transition-colors hover:bg-muted/60"
                >
                  <span className="text-xs font-medium text-muted-foreground">{a.kind}</span>
                  <p className="line-clamp-2">{a.text}</p>
                </Link>
              ))}
            </CardContent>
          </Card>

          <PtInvitesCard />

          <RecentPurchases />
        </div>
      </div>
    </div>
  )
}

/** Senaste köpen hos PT:n, med klientens profilbild. */
function RecentPurchases() {
  const { data, me } = useAppData()
  const recent = data.purchases
    .filter((p) => p.trainerId === me.id && p.status === "paid" && p.kind !== "legacy")
    .sort((a, b) => (b.paidAt ?? b.createdAt).localeCompare(a.paidAt ?? a.createdAt))
    .slice(0, 5)
  if (!recent.length) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShoppingBag className="size-4" /> Senaste köp
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2" data-testid="recent-purchases">
        {recent.map((p) => {
          const client = data.clients.find((c) => c.id === p.clientId)
          return (
            <Link key={p.id} href={`/pt/klienter/${p.clientId}`} className="flex items-center gap-3 rounded-lg border p-2.5 text-sm hover:bg-muted/60">
              <PersonAvatar name={client?.name ?? "Klient"} src={client?.avatarUrl} className="size-8" />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{client?.name ?? "Klient"}</span>
                <span className="block truncate text-xs text-muted-foreground">
                  {p.title}
                  {(p.quantity ?? 1) > 1 && ` × ${p.quantity}`}
                </span>
              </span>
              <span className="shrink-0 text-xs font-medium tabular">{formatSek(p.priceSek)}</span>
            </Link>
          )
        })}
      </CardContent>
    </Card>
  )
}

function average(values: number[]) {
  return values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null
}
