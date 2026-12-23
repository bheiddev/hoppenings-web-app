'use client'

import { useMemo, useState } from 'react'
import { Colors } from '@/lib/colors'
import type { DailyChartModel } from '@/lib/adminDailySeries'

type Props = {
  title: string
  subtitle?: string
  model: DailyChartModel
  height?: number
}

function niceMax(raw: number): number {
  if (raw <= 0) return 4
  const padded = raw * 1.05
  const magnitude = 10 ** Math.floor(Math.log10(padded))
  const normalized = padded / magnitude
  const nice =
    normalized <= 1 ? 1 :
    normalized <= 2 ? 2 :
    normalized <= 3 ? 3 :
    normalized <= 4 ? 4 :
    normalized <= 5 ? 5 :
    normalized <= 6 ? 6 :
    normalized <= 7 ? 7 :
    normalized <= 8 ? 8 : 10
  return Math.max(4, Math.ceil(nice * magnitude))
}

export function AdminLineChart({ title, subtitle, model, height = 280 }: Props) {
  const [hoverIndex, setHoverIndex] = useState<number | null>(null)
  const { days, series } = model

  const chart = useMemo(() => {
    const padL = 36
    const padR = 12
    const padT = 16
    const padB = 36
    const w = 920
    const h = height
    const innerW = w - padL - padR
    const innerH = h - padT - padB
    const maxValue = niceMax(Math.max(0, ...series.flatMap((s) => s.values)))
    const yTicks = 4
    const xCount = Math.max(days.length - 1, 1)

    const xAt = (i: number) => padL + (i / xCount) * innerW
    const yAt = (v: number) => padT + innerH - (v / maxValue) * innerH

    const paths = series.map((s) => {
      const d = s.values
        .map((v, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(2)},${yAt(v).toFixed(2)}`)
        .join(' ')
      return { ...s, d }
    })

    const yTickVals = Array.from({ length: yTicks + 1 }, (_, i) =>
      Math.round((maxValue * i) / yTicks)
    )

    // ~6 x labels across the window
    const labelEvery = Math.max(1, Math.ceil(days.length / 6))
    const xLabels = days
      .map((day, i) => ({ day, i }))
      .filter(({ i }) => i === 0 || i === days.length - 1 || i % labelEvery === 0)

    return { w, h, padL, padR, padT, padB, innerW, innerH, maxValue, xAt, yAt, paths, yTickVals, xLabels }
  }, [days, series, height])

  const hover = hoverIndex != null ? days[hoverIndex] : null

  return (
    <div
      className="rounded-lg border p-4 space-y-3"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3
            className="text-lg font-semibold"
            style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            {title}
          </h3>
          {subtitle ? (
            <p className="text-sm mt-0.5" style={{ color: Colors.textSecondary }}>
              {subtitle}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {series.map((s) => (
            <div key={s.key} className="flex items-center gap-1.5 text-xs" style={{ color: Colors.textSecondary }}>
              <span
                className="inline-block h-2 w-4 rounded-sm"
                style={{ backgroundColor: s.color }}
                aria-hidden
              />
              {s.label}
            </div>
          ))}
        </div>
      </div>

      <div className="relative w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${chart.w} ${chart.h}`}
          className="w-full min-w-[640px] h-auto"
          role="img"
          aria-label={title}
          onMouseLeave={() => setHoverIndex(null)}
        >
          {chart.yTickVals.map((v) => {
            const y = chart.yAt(v)
            return (
              <g key={`y-${v}`}>
                <line
                  x1={chart.padL}
                  x2={chart.w - chart.padR}
                  y1={y}
                  y2={y}
                  stroke={Colors.dividerLight}
                  strokeWidth={1}
                />
                <text
                  x={chart.padL - 8}
                  y={y + 3}
                  textAnchor="end"
                  fontSize={11}
                  fill={Colors.textMuted}
                >
                  {v}
                </text>
              </g>
            )
          })}

          {chart.xLabels.map(({ day, i }) => (
            <text
              key={`x-${day.ymd}`}
              x={chart.xAt(i)}
              y={chart.h - 10}
              textAnchor="middle"
              fontSize={11}
              fill={Colors.textMuted}
            >
              {day.tickLabel}
            </text>
          ))}

          {chart.paths.map((p) => (
            <path
              key={p.key}
              d={p.d}
              fill="none"
              stroke={p.color}
              strokeWidth={2.25}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}

          {/* Hit targets for day hover */}
          {days.map((day, i) => {
            const x = chart.xAt(i)
            const prev = i === 0 ? chart.padL : (chart.xAt(i - 1) + x) / 2
            const next = i === days.length - 1 ? chart.w - chart.padR : (x + chart.xAt(i + 1)) / 2
            return (
              <rect
                key={`hit-${day.ymd}`}
                x={prev}
                y={chart.padT}
                width={Math.max(1, next - prev)}
                height={chart.innerH}
                fill="transparent"
                onMouseEnter={() => setHoverIndex(i)}
              />
            )
          })}

          {hoverIndex != null ? (
            <line
              x1={chart.xAt(hoverIndex)}
              x2={chart.xAt(hoverIndex)}
              y1={chart.padT}
              y2={chart.padT + chart.innerH}
              stroke={Colors.textMuted}
              strokeWidth={1}
              strokeDasharray="3 3"
            />
          ) : null}

          {hoverIndex != null
            ? series.map((s) => (
                <circle
                  key={`dot-${s.key}`}
                  cx={chart.xAt(hoverIndex)}
                  cy={chart.yAt(s.values[hoverIndex] ?? 0)}
                  r={3.5}
                  fill={s.color}
                  stroke={Colors.surface}
                  strokeWidth={1.5}
                />
              ))
            : null}
        </svg>

        {hover && hoverIndex != null ? (
          <div
            className="pointer-events-none absolute top-2 right-2 rounded-md border px-3 py-2 text-xs shadow-sm"
            style={{
              borderColor: Colors.dividerLight,
              backgroundColor: Colors.surface,
              color: Colors.textDark,
              minWidth: '10rem',
            }}
          >
            <div className="font-semibold mb-1" style={{ fontFamily: 'var(--font-fjalla-one)' }}>
              {hover.dateLabel}
            </div>
            <ul className="space-y-0.5">
              {series.map((s) => (
                <li key={s.key} className="flex items-center justify-between gap-4">
                  <span className="flex items-center gap-1.5" style={{ color: Colors.textSecondary }}>
                    <span
                      className="inline-block h-2 w-2 rounded-full"
                      style={{ backgroundColor: s.color }}
                    />
                    {s.label}
                  </span>
                  <span className="tabular-nums font-semibold">
                    {(s.values[hoverIndex] ?? 0).toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  )
}
