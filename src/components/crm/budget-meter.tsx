"use client"

import { Gauge, Plus, Trash2 } from "lucide-react"
import * as React from "react"
import { toast } from "sonner"

import { ApiError, crm, Field } from "@/components/crm/parts"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { BUDGET_YEAR, budgetPlan, budgetView, EQUITY_FLOOR, MAX_DEFICIT, SHARE_CAPITAL, VARIABLE_SHARE, COST_CAP, COST_CATEGORIES, COST_CATEGORY_HINT, FIXED_MONTHLY, COST_CATEGORY_LABEL, kr, ratio, REVENUE_TARGET, type BudgetData, type Cost, type CostCategory, type Level } from "@/lib/crm/budget"
import { cn } from "@/lib/utils"

/**
 * Budgetmätaren (v87): ett kort med två staplar – månadens intäkter mot målet
 * och månadens kostnader mot taket – och en rad om året hittills. Planen och
 * kostnadsloggen ligger bakom en knapp, så att kortet förblir lugnt.
 */
export function BudgetMeter() {
  const [data, setData] = React.useState<BudgetData | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [open, setOpen] = React.useState(false)

  const load = React.useCallback(
    () =>
      crm<{ budget: BudgetData }>("budget.get", { year: BUDGET_YEAR }).then(
        ({ budget }) => {
          setData(budget)
          setError(null)
        },
        (e) => setError(e instanceof ApiError ? e.message : "Kunde inte läsa budgeten")
      ),
    []
  )
  React.useEffect(() => {
    let live = true
    crm<{ budget: BudgetData }>("budget.get", { year: BUDGET_YEAR }).then(
      ({ budget }) => live && setData(budget),
      (e) => live && setError(e instanceof ApiError ? e.message : "Kunde inte läsa budgeten")
    )
    return () => {
      live = false
    }
  }, [])

  if (error)
    return (
      <p className="rounded-2xl border border-border/70 bg-card px-4 py-3 text-xs text-muted-foreground" data-testid="budget-error">
        Budgetmätaren: {error}
      </p>
    )
  if (!data) return <div className="h-[8.5rem] rounded-2xl skeleton" aria-busy="true" aria-label="Laddar budgeten" />

  const v = budgetView(data.months, new Date())
  const result = v.ytd.result
  return (
    <section className="rounded-2xl border border-border/70 bg-card p-4 shadow-card" aria-label={`Budget ${BUDGET_YEAR}`} data-testid="budget">
      <header className="flex items-center justify-between gap-3">
        <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold">
          <Gauge className="size-4 shrink-0 text-primary" aria-hidden />
          <span className="truncate">
            Budget {BUDGET_YEAR} · <span className="capitalize">{v.monthLabel}</span>
          </span>
        </h2>
        <Button size="sm" variant="ghost" className="-mr-2 shrink-0" onClick={() => setOpen(true)} data-testid="budget-open">
          Plan &amp; kostnader
        </Button>
      </header>

      <div className="mt-3 grid gap-3 sm:grid-cols-3 sm:gap-6">
        <Bar label="Intäkter" value={v.revenue} of={v.revenueTarget} level={v.revenueLevel} marker={v.phase === "during" ? v.revenuePace : undefined} suffix="mål" testId="budget-revenue" />
        <Bar label="Kostnader" value={v.costs} of={v.costCap} level={v.costLevel} suffix="tak" testId="budget-costs" />
        <Bar
          label="Eget kapital"
          value={v.equity}
          of={Math.max(SHARE_CAPITAL, v.equity)}
          level={v.equityLevel}
          marker={EQUITY_FLOOR}
          markerTitle={`Under ${kr(EQUITY_FLOOR)} måste en kontrollbalansräkning upprättas`}
          detail={<>gräns {kr(EQUITY_FLOOR)}</>}
          testId="budget-equity"
        />
      </div>

      <p className="mt-3 text-xs text-muted-foreground" data-testid="budget-summary">
        {v.phase === "before" ? (
          <>
            Året startar 1 januari. Mål {kr(REVENUE_TARGET)}, kostnader högst {kr(COST_CAP)} – betalas av intäkterna, aktiekapitalet är bufferten.
          </>
        ) : (
          <>
            Hittills i år: <span className={cn("font-medium tabular", result >= v.ytd.planResult ? "text-primary" : "text-warning")}>{signed(result)}</span> (plan {signed(v.ytd.planResult)})
          </>
        )}
      </p>

      <BudgetDialog
        open={open}
        onOpenChange={setOpen}
        costs={data.costs}
        onAdded={() => void load()}
        onDeleted={(id) => {
          setData((d) => (d ? { ...d, costs: d.costs.filter((c) => c.id !== id) } : d))
          void load()
        }}
      />
    </section>
  )
}

const signed = (n: number) => (n > 0 ? `+${kr(n)}` : n < 0 ? `−${kr(-n)}` : kr(0))

const LEVEL_BAR: Record<Level, string> = { good: "bg-primary", warn: "bg-warning", bad: "bg-destructive" }

function Bar({ label, value, of, level, marker, markerTitle, suffix, detail, testId }: { label: string; value: number; of: number; level: Level; marker?: number; markerTitle?: string; suffix?: string; detail?: React.ReactNode; testId: string }) {
  return (
    <div data-testid={testId} data-level={level}>
      <p className="flex items-baseline justify-between gap-2 text-xs">
        <span className="font-medium">{label}</span>
        <span className="truncate text-muted-foreground tabular">
          <span className="font-semibold text-foreground">{kr(value)}</span> {detail ?? <>av {kr(of)} {suffix}</>}
        </span>
      </p>
      <span className="relative mt-1.5 block h-2 overflow-hidden rounded-full bg-muted" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={of} aria-valuenow={value}>
        <span className={cn("block h-full origin-left rounded-full transition-transform duration-700 ease-[var(--ease-out-soft)]", LEVEL_BAR[level])} style={{ transform: `scaleX(${ratio(value, of)})` }} />
        {marker !== undefined && marker > 0 && <span className="absolute inset-y-0 w-0.5 bg-foreground/60" style={{ left: `${ratio(marker, of) * 100}%` }} title={markerTitle ?? `Där du bör vara i dag: ${kr(marker)}`} />}
      </span>
    </div>
  )
}

function BudgetDialog({ open, onOpenChange, costs, onAdded, onDeleted }: { open: boolean; onOpenChange: (o: boolean) => void; costs: Cost[]; onAdded: () => void; onDeleted: (id: string) => void }) {
  const plan = React.useMemo(() => budgetPlan(), [])
  const today = new Date().toISOString().slice(0, 10)
  const [form, setForm] = React.useState({ spentOn: today < `${BUDGET_YEAR}-01-01` ? `${BUDGET_YEAR}-01-01` : today, category: "marketing" as CostCategory, amount: "", note: "" })
  const [busy, setBusy] = React.useState(false)

  const add = async (e: React.FormEvent) => {
    e.preventDefault()
    const amountSek = Number(form.amount.replace(/\s/g, "").replace(",", "."))
    if (!(amountSek > 0)) return toast.error("Ange ett belopp")
    setBusy(true)
    try {
      await crm("cost.add", { cost: { spentOn: form.spentOn, category: form.category, amountSek, note: form.note.trim() || null } })
      setForm((f) => ({ ...f, amount: "", note: "" }))
      toast.success("Kostnaden är sparad")
      onAdded()
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Kunde inte spara")
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-x-hidden overflow-y-auto sm:max-w-lg" data-testid="budget-dialog">
        <DialogHeader>
          <DialogTitle>Budget {BUDGET_YEAR}</DialogTitle>
          <DialogDescription>
            Mål {kr(REVENUE_TARGET)} i intäkter exkl. moms. Bolaget har bara aktiekapitalet ({kr(SHARE_CAPITAL)}), så kostnaderna betalas av intäkterna: högst {kr(COST_CAP)} på året, och taket växer med intäkterna.
          </DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="plan">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="plan">Plan</TabsTrigger>
            <TabsTrigger value="costs" data-testid="budget-tab-costs">
              Kostnader
            </TabsTrigger>
          </TabsList>

          <TabsContent value="plan" className="space-y-3 pt-2">
            <table className="w-full text-sm tabular" data-testid="budget-plan">
              <thead>
                <tr className="border-b border-border/70 text-left text-xs text-muted-foreground">
                  <th className="py-2 font-medium">Månad</th>
                  <th className="py-2 text-right font-medium">Intäktsmål</th>
                  <th className="py-2 text-right font-medium">Kostnadstak</th>
                  <th className="hidden py-2 text-right font-medium sm:table-cell">Ackumulerat</th>
                </tr>
              </thead>
              <tbody>
                {plan.map((m) => (
                  <tr key={m.month} className="border-b border-border/40 last:border-0">
                    <td className="py-1.5 capitalize">{m.label.slice(0, 3)}</td>
                    <td className="py-1.5 text-right">{kr(m.target)}</td>
                    <td className="py-1.5 text-right">{kr(m.cap)}</td>
                    <td className={cn("hidden py-1.5 text-right sm:table-cell", m.accumulated < 0 ? "text-warning" : "text-primary")}>{signed(m.accumulated)}</td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td className="pt-2">Totalt</td>
                  <td className="pt-2 text-right">{kr(REVENUE_TARGET)}</td>
                  <td className="pt-2 text-right">{kr(COST_CAP)}</td>
                  <td className="hidden pt-2 text-right text-primary sm:table-cell">{signed(REVENUE_TARGET - COST_CAP)}</td>
                </tr>
              </tbody>
            </table>
            <ul className="space-y-1.5 rounded-xl bg-muted/50 p-3 text-xs leading-relaxed text-muted-foreground">
              <li>Kostnadstaket per månad = grundkostnader {kr(FIXED_MONTHLY)} + {Math.round(VARIABLE_SHARE * 100)} % av månadens intäktsmål till marknadsföring och sälj. Inga löner.</li>
              <li>Följs planen är underskottet som störst {kr(MAX_DEFICIT)} (april). Det egna kapitalet håller sig då över {kr(SHARE_CAPITAL - MAX_DEFICIT)}.</li>
              <li>Under {kr(EQUITY_FLOOR)} i eget kapital (hälften av aktiekapitalet) måste styrelsen upprätta en kontrollbalansräkning. Stapeln Eget kapital blir gul på väg dit och röd under gränsen.</li>
              <li>Ligger intäkterna efter målet: spendera efter de faktiska intäkterna, inte efter taket – skjut marknadsföringen framåt.</li>
            </ul>
          </TabsContent>

          <TabsContent value="costs" className="space-y-4 pt-2">
            <form onSubmit={add} className="grid grid-cols-1 gap-x-3 gap-y-4 sm:grid-cols-2" data-testid="cost-form">
              <Field label="Belopp (kr exkl. moms)" htmlFor="cost-amount">
                <Input id="cost-amount" inputMode="decimal" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} placeholder="2 500" autoComplete="off" />
              </Field>
              <Field label="Datum" htmlFor="cost-date">
                <Input id="cost-date" type="date" value={form.spentOn} min="2020-01-01" max="2100-12-31" onChange={(e) => setForm((f) => ({ ...f, spentOn: e.target.value }))} />
              </Field>
              <Field label="Kategori" className="sm:col-span-2" hint={COST_CATEGORY_HINT[form.category]}>
                <Select value={form.category} onValueChange={(v) => setForm((f) => ({ ...f, category: v as CostCategory }))}>
                  <SelectTrigger className="w-full" aria-label="Kategori">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {COST_CATEGORIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {COST_CATEGORY_LABEL[c]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Notering (valfri)" htmlFor="cost-note" className="sm:col-span-2">
                <Input id="cost-note" value={form.note} maxLength={200} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} placeholder="t.ex. Instagramkampanj" />
              </Field>
              <Button type="submit" className="sm:col-span-2" disabled={busy || !form.amount.trim()} data-testid="cost-save">
                <Plus /> Lägg till kostnad
              </Button>
            </form>

            {costs.length === 0 ? (
              <p className="text-center text-xs text-muted-foreground">Inga kostnader loggade för {BUDGET_YEAR} än.</p>
            ) : (
              <ul className="divide-y divide-border/50 rounded-xl border border-border/70" data-testid="cost-list">
                {costs.map((c) => (
                  <li key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm" data-testid="cost-row">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{c.note || COST_CATEGORY_LABEL[c.category]}</p>
                      <p className="text-xs text-muted-foreground">
                        {c.spentOn} · {COST_CATEGORY_LABEL[c.category]}
                      </p>
                    </div>
                    <span className="shrink-0 font-medium tabular">{kr(c.amountSek)}</span>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Ta bort ${c.note || COST_CATEGORY_LABEL[c.category]}`}
                      onClick={async () => {
                        try {
                          await crm("cost.delete", { id: c.id })
                          onDeleted(c.id)
                        } catch (e) {
                          toast.error(e instanceof ApiError ? e.message : "Kunde inte ta bort")
                        }
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
