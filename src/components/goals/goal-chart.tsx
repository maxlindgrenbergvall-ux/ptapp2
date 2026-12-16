"use client"

import * as React from "react"
import { Area, CartesianGrid, ComposedChart, Line, ReferenceDot, ReferenceLine, XAxis, YAxis } from "recharts"

import { ChartFrame } from "@/components/charts/progress-charts"
import { ChartContainer, ChartTooltip, ChartTooltipContent, TOOLTIP_MOTION, useDrawOnce, type ChartConfig } from "@/components/ui/chart"
import type { ChartSeries, ProjectionPoint, SeriesKey } from "@/lib/goals/metabolism"

/** Färger: vikt i varumärkets grön, fett orange, muskler blå (validerade för färgblindhet, ljust och mörkt läge). */
const COLOR: Record<SeriesKey, string> = {
  weightDelta: "var(--chart-brand)",
  fatDelta: "var(--chart-2)",
  leanDelta: "var(--chart-1)",
}

/** v93: jämna skalsteg på y-axeln (0,5 / 1 / 2 / 5 … kg) som alltid täcker 0 och alla värden. */
export function niceTicks(lo: number, hi: number, count = 4): number[] {
  const span = Math.max(hi - lo, 1)
  const raw = span / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw) ?? 10 * mag
  const start = Math.floor(lo / step) * step
  const end = Math.ceil(hi / step) * step
  const ticks: number[] = []
  for (let v = start; v <= end + step / 1000; v += step) ticks.push(Math.round(v * 100) / 100)
  // Lite luft ovanför/under linjen när den slutar precis på en gräns.
  if (ticks.at(-1) === hi && hi > 0) ticks.push(Math.round((end + step) * 100) / 100)
  if (ticks[0] === lo && lo < 0) ticks.unshift(Math.round((start - step) * 100) / 100)
  return ticks
}

/** v93: veckor på x-axeln med jämnt avstånd (Start, v4, v8 …) och sista veckan. */
export function weekTicks(lastWeek: number, max = 5): number[] {
  if (lastWeek <= 0) return [0]
  const step = [1, 2, 4, 8, 12, 26, 52].find((x) => lastWeek / x <= max - 1) ?? 52
  const ticks: number[] = []
  for (let w = 0; w <= lastWeek; w += step) ticks.push(w)
  if (ticks.at(-1) !== lastWeek) {
    if (lastWeek - ticks.at(-1)! < step / 2) ticks.pop()
    ticks.push(lastWeek)
  }
  return ticks
}

/** En liten etikett överst på en lodrät markering ("Nu", "Målvikt"). */
function ChartFlag({ text, brand, viewBox }: { text: string; brand?: boolean; viewBox?: { x?: number; y?: number } }) {
  const x = viewBox?.x ?? 0
  const y = (viewBox?.y ?? 0) - 12
  const w = text.length * 6.2 + 12
  return (
    <g transform={`translate(${x - w / 2}, ${y})`} pointerEvents="none">
      <rect width={w} height={16} rx={8} fill={brand ? "var(--chart-brand)" : "var(--muted)"} />
      <text x={w / 2} y={11.5} textAnchor="middle" fontSize={10} fontWeight={600} fill={brand ? "var(--background)" : "var(--foreground)"}>
        {text}
      </text>
    </g>
  )
}

const kg = (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : "±"}${Math.abs(n).toLocaleString("sv-SE", { maximumFractionDigits: 1 })} kg`

/**
 * Framtidsgrafen: förväntad förändring (kg) vecka för vecka. En linje för ett
 * mål (vikt eller muskelmassa) – två linjer i samma diagram när fett- och
 * muskelmål kombineras (t.ex. viktnedgång + muskelmassa eller rekomp).
 * Alla linjer är förändring från start, så de delar en y-axel.
 */
export function GoalProjectionChart({
  points,
  series,
  reachedWeek,
  actual,
  adaptive,
  nowWeek,
  size = "md",
  className,
}: {
  points: ProjectionPoint[]
  series: ChartSeries[]
  reachedWeek?: number | null
  /** Faktiska vägningar (förändring i kg från start) per vecka – ritas ovanpå planen (Framsteg). */
  actual?: { week: number; delta: number }[]
  /** v34: uppdaterad prognos (uppmätt förbränning och träningsfrekvens) – streckad, från senaste vägningen. */
  adaptive?: ProjectionPoint[]
  /** Markerar "Nu" på x-axeln. */
  nowWeek?: number
  /** "lg" (v40): den stora grafen i Framsteg. */
  size?: "md" | "lg"
  className?: string
}) {
  const hasAdaptive = !!adaptive?.length
  // Planen ritas först, sedan den uppdaterade prognosen och sist de faktiska vägningarna.
  const draw = useDrawOnce()
  const uid = React.useId().replace(/:/g, "")
  const drawn = draw.animationDuration === 250
  const config = {
    ...Object.fromEntries(series.map((s) => [s.key, { label: hasAdaptive ? `${s.label} (plan)` : s.label, color: COLOR[s.key] }])),
    ...(hasAdaptive ? Object.fromEntries(series.map((s) => [`adaptive_${s.key}`, { label: `${s.label} (uppdaterad)`, color: COLOR[s.key] }])) : {}),
    ...(actual?.length ? { actualDelta: { label: "Faktisk vikt", color: "var(--chart-3)" } } : {}),
  } satisfies ChartConfig
  type Row = ProjectionPoint & { actualDelta?: number } & Partial<Record<`adaptive_${SeriesKey}`, number>>
  const rows: Row[] = points.map((p) => {
    const a = actual?.find((x) => x.week === p.week)
    const ad = adaptive?.find((x) => x.week === p.week)
    return {
      ...p,
      ...(a ? { actualDelta: a.delta } : {}),
      ...(ad ? Object.fromEntries(series.map((s) => [`adaptive_${s.key}`, ad[s.key]])) : {}),
    }
  })
  const values = [
    ...points.flatMap((p) => series.map((s) => p[s.key])),
    ...(actual ?? []).map((a) => a.delta),
    ...(adaptive ?? []).filter((p) => p.week <= (points.at(-1)?.week ?? 0)).flatMap((p) => series.map((s) => p[s.key])),
  ]
  const lo = Math.min(0, ...values)
  const hi = Math.max(0, ...values)
  // v93: jämna skalsteg (1, 2, 5 …) och jämnt utspridda veckor i stället för Rechartss egna val.
  const yTicks = niceTicks(lo, hi, size === "lg" ? 5 : 4)
  const domain = [yTicks[0], yTicks.at(-1)!]
  const last = points.at(-1)
  const lastWeek = last?.week ?? 0
  const xTicks = weekTicks(lastWeek, size === "lg" ? 6 : 5)
  const ends = series.map((s) => ({ ...s, value: (hasAdaptive ? adaptive?.filter((p) => p.week <= lastWeek).at(-1)?.[s.key] : undefined) ?? last?.[s.key] ?? 0 }))
  const lineStyles = [hasAdaptive ? "plan" : null, hasAdaptive ? "updated" : null, actual?.length ? "actual" : null].filter(Boolean) as ("plan" | "updated" | "actual")[]

  return (
    <div className={className} data-testid="goal-chart" data-series={series.map((s) => s.key).join(",")} data-adaptive={hasAdaptive ? "1" : undefined}>
      {/* v93: kompakt förklaring – färg per serie med slutvärdet, och linjestilarna en gång. */}
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5 pl-1" data-testid="goal-chart-legend">
          {ends.map((s) => (
            <li key={s.key} className="flex items-baseline gap-2">
              <span aria-hidden className="size-2.5 translate-y-[-1px] self-center rounded-full" style={{ background: COLOR[s.key], boxShadow: `0 0 0 3px color-mix(in oklab, ${COLOR[s.key]} 22%, transparent)` }} />
              <span className="text-xs text-muted-foreground">{s.label}</span>
              <span className="text-sm font-semibold tabular" style={{ color: COLOR[s.key] }}>
                {kg(s.value)}
              </span>
            </li>
          ))}
        </ul>
        {lineStyles.length > 0 && (
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
            {lineStyles.map((k) => (
              <li key={k} className="flex items-center gap-1.5">
                <svg aria-hidden width="18" height="6" viewBox="0 0 18 6" className="overflow-visible">
                  {k === "plan" && <line x1="0" y1="3" x2="18" y2="3" stroke="currentColor" strokeOpacity={0.45} strokeWidth="2.5" strokeLinecap="round" />}
                  {k === "updated" && <line x1="0" y1="3" x2="18" y2="3" stroke="currentColor" strokeWidth="2.5" strokeDasharray="5 3" />}
                  {k === "actual" && (
                    <>
                      <line x1="0" y1="3" x2="18" y2="3" stroke="var(--chart-3)" strokeWidth="2" />
                      <circle cx="9" cy="3" r="2.6" fill="var(--chart-3)" stroke="var(--background)" strokeWidth="1.2" />
                    </>
                  )}
                </svg>
                {k === "plan" ? "Plan" : k === "updated" ? "Uppdaterad prognos" : "Dina vägningar"}
              </li>
            ))}
          </ul>
        )}
      </div>
      <ChartFrame
        caption={`Förväntad utveckling i ${points.length - 1} veckor: ${series.map((s) => `${s.label.toLowerCase()} ${kg(last?.[s.key] ?? 0)}`).join(", ")}`}
        table={{
          head: [
            "Vecka",
            ...series.map((s) => `${s.label}${hasAdaptive ? ", plan" : ""} (kg)`),
            ...(hasAdaptive ? series.map((s) => `${s.label}, uppdaterad (kg)`) : []),
            "Vikt (kg)",
            ...(actual?.length ? ["Faktisk (kg)"] : []),
          ],
          rows: rows.map((p) => [
            String(p.week),
            ...series.map((s) => kg(p[s.key])),
            ...(hasAdaptive ? series.map((s) => (p[`adaptive_${s.key}`] === undefined ? "–" : kg(p[`adaptive_${s.key}`]!))) : []),
            p.weightKg.toFixed(1),
            ...(actual?.length ? [p.actualDelta === undefined ? "–" : kg(p.actualDelta)] : []),
          ]),
        }}
      >
        <ChartContainer config={config} className={size === "lg" ? "aspect-auto h-72 w-full sm:h-96" : "aspect-auto h-56 w-full sm:h-64"}>
          <ComposedChart data={rows} margin={{ left: 0, right: 12, top: 14, bottom: 0 }}>
            <defs>
              {series.map((s) => (
                <linearGradient key={s.key} id={`goal-fill-${uid}-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={COLOR[s.key]} stopOpacity={hasAdaptive ? 0.12 : 0.28} />
                  <stop offset="100%" stopColor={COLOR[s.key]} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid vertical={false} stroke="var(--border)" strokeOpacity={0.55} />
            <XAxis
              dataKey="week"
              type="number"
              domain={[0, lastWeek]}
              ticks={xTicks}
              interval={0}
              tickLine={false}
              axisLine={false}
              tickMargin={10}
              fontSize={11}
              tick={{ fill: "var(--muted-foreground)" }}
              tickFormatter={(w: number) => (w === 0 ? "Start" : `v${w}`)}
            />
            <YAxis
              tickLine={false}
              axisLine={false}
              tickMargin={6}
              fontSize={11}
              width={38}
              domain={domain}
              ticks={yTicks}
              interval={0}
              tick={{ fill: "var(--muted-foreground)" }}
              tickFormatter={(v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toLocaleString("sv-SE", { maximumFractionDigits: 1 })}`}
            />
            <ReferenceLine y={0} stroke="var(--muted-foreground)" strokeOpacity={0.5} strokeWidth={1} />
            {nowWeek ? <ReferenceLine x={nowWeek} stroke="var(--foreground)" strokeOpacity={0.35} strokeDasharray="2 3" label={<ChartFlag text="Nu" />} /> : null}
            {reachedWeek ? <ReferenceLine x={reachedWeek} stroke="var(--chart-brand)" strokeOpacity={0.7} strokeDasharray="3 3" label={<ChartFlag text="Målvikt" brand />} /> : null}
            <ChartTooltip
              {...TOOLTIP_MOTION}
              cursor={{ stroke: "var(--muted-foreground)", strokeOpacity: 0.5, strokeDasharray: "3 3" }}
              content={
                <ChartTooltipContent
                  labelFormatter={(_, payload) => {
                    const p = payload?.[0]?.payload as ProjectionPoint | undefined
                    return p ? `${p.week === 0 ? "Start" : `Vecka ${p.week}`} · ${p.weightKg.toLocaleString("sv-SE", { maximumFractionDigits: 1 })} kg` : ""
                  }}
                  formatter={(value, name) =>
                    String(name).startsWith("fill_") ? null : (
                      <span className="flex w-full justify-between gap-3">
                        <span className="text-muted-foreground">{config[name as keyof typeof config]?.label ?? name}</span>
                        <span className="font-medium tabular">{kg(Number(value))}</span>
                      </span>
                    )
                  }
                />
              }
            />
            {/* Mjuk yta under planen (bara fyllning – linjen ritas ovanpå). */}
            {!hasAdaptive &&
              series.map((s) => (
              <Area key={`fill_${s.key}`} name={`fill_${s.key}`} dataKey={s.key} type="monotone" stroke="none" fill={`url(#goal-fill-${uid}-${s.key})`} baseValue={0} isAnimationActive={false} activeDot={false} tooltipType="none" />
            ))}
            {series.map((s) => (
              <Line
                key={s.key}
                dataKey={s.key}
                type="monotone"
                stroke={`var(--color-${s.key})`}
                strokeWidth={hasAdaptive ? 2 : 3}
                strokeOpacity={hasAdaptive ? 0.45 : 1}
                strokeLinecap="round"
                dot={false}
                activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--background)" }}
                {...draw}
              />
            ))}
            {hasAdaptive &&
              series.map((s) => (
                <Line
                  key={`adaptive_${s.key}`}
                  dataKey={`adaptive_${s.key}`}
                  type="monotone"
                  stroke={`var(--color-adaptive_${s.key})`}
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                  strokeLinecap="round"
                  dot={false}
                  connectNulls
                  activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--background)" }}
                  {...draw}
                />
              ))}
            {actual?.length ? (
              <Line
                dataKey="actualDelta"
                type="monotone"
                stroke="var(--color-actualDelta)"
                strokeWidth={2}
                dot={{ r: 3.5, strokeWidth: 1.5, stroke: "var(--background)", fill: "var(--color-actualDelta)" }}
                activeDot={{ r: 5, strokeWidth: 2, stroke: "var(--background)" }}
                connectNulls
                {...draw}
                animationBegin={drawn ? 0 : 400}
              />
            ) : null}
            {/* Slutpunkten markeras med en ring. */}
            {!hasAdaptive && last
              ? series.map((s) => <ReferenceDot key={`end_${s.key}`} x={last.week} y={last[s.key]} r={4.5} fill={COLOR[s.key]} stroke="var(--background)" strokeWidth={2} ifOverflow="extendDomain" />)
              : null}
          </ComposedChart>
        </ChartContainer>
      </ChartFrame>
    </div>
  )
}
