'use client'

import {
  Aperture,
  ArrowRight,
  ArrowUp,
  Beer,
  Blend,
  Box,
  ChevronsRight,
  CircleDot,
  Clock,
  FlipVertical2,
  Frame,
  MoveDiagonal,
  MoveRight,
  PanelLeft,
  RectangleHorizontal,
  Rows2,
  Slash,
  Stamp,
  Type,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { Colors } from '@/lib/colors'
import {
  DEFAULT_HANDOFF_STYLES,
  DEFAULT_HANDOFF_TRANSITIONS,
  HANDOFF_STYLES,
  HANDOFF_TRANSITIONS,
  type HandoffStyleId,
  type HandoffTransitionId,
} from '@/components/reels/handoff'

export {
  DEFAULT_HANDOFF_STYLES,
  DEFAULT_HANDOFF_TRANSITIONS,
  type HandoffStyleId,
  type HandoffTransitionId,
}

const ICONS: Record<string, LucideIcon> = {
  PanelLeft,
  Stamp,
  RectangleHorizontal,
  Rows2,
  CircleDot,
  ChevronsRight,
  Beer,
  Slash,
  Type,
  Frame,
  ArrowRight,
  Aperture,
  ArrowUp,
  FlipVertical2,
  Clock,
  MoveRight,
  Zap,
  MoveDiagonal,
  Blend,
  Box,
}

type Option<T extends string> = { id: T; name: string; blurb: string; icon: string }

function ToggleGroup<T extends string>({
  title,
  hint,
  options,
  enabled,
  onChange,
}: {
  title: string
  hint: string
  options: Option<T>[]
  enabled: T[]
  onChange: (next: T[]) => void
}) {
  function toggle(id: T) {
    if (enabled.includes(id)) {
      const next = enabled.filter((x) => x !== id)
      onChange(next.length ? next : enabled) // keep at least one
      return
    }
    onChange([...enabled, id])
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div
            className="text-xs font-semibold uppercase tracking-wide"
            style={{ color: Colors.textDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            {title}
          </div>
          <p className="text-[11px] mt-0.5" style={{ color: Colors.textMuted }}>
            {hint}
          </p>
        </div>
        <button
          type="button"
          className="text-[11px] font-medium underline"
          style={{ color: Colors.primary }}
          onClick={() => onChange(options.map((o) => o.id))}
        >
          Enable all
        </button>
      </div>

      <div className="grid gap-1.5">
        {options.map((opt) => {
          const Icon = ICONS[opt.icon]
          const on = enabled.includes(opt.id)
          return (
            <label
              key={opt.id}
              className="flex items-start gap-2.5 rounded border px-2.5 py-2 cursor-pointer"
              style={{
                borderColor: on ? Colors.accent : Colors.dividerLight,
                backgroundColor: on ? '#FFF9E0' : Colors.surface,
              }}
            >
              <input type="checkbox" className="mt-1" checked={on} onChange={() => toggle(opt.id)} />
              {Icon ? (
                <Icon
                  size={18}
                  className="mt-0.5 shrink-0"
                  style={{ color: on ? Colors.primaryDark : Colors.textMuted }}
                  strokeWidth={2.2}
                />
              ) : null}
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className="text-xs font-semibold" style={{ color: Colors.textDark }}>
                    {opt.name}
                  </span>
                  <button
                    type="button"
                    className="text-[10px] uppercase tracking-wide"
                    style={{ color: Colors.primary }}
                    onClick={(e) => {
                      e.preventDefault()
                      onChange([opt.id])
                    }}
                  >
                    Solo
                  </button>
                </span>
                <span className="block text-[11px] leading-snug" style={{ color: Colors.textSecondary }}>
                  {opt.blurb}
                </span>
              </span>
            </label>
          )
        })}
      </div>
    </div>
  )
}

export function HandoffStyleToggles({
  styles,
  onStylesChange,
  transitions,
  onTransitionsChange,
}: {
  styles: HandoffStyleId[]
  onStylesChange: (next: HandoffStyleId[]) => void
  transitions: HandoffTransitionId[]
  onTransitionsChange: (next: HandoffTransitionId[]) => void
}) {
  return (
    <div className="space-y-5">
      <ToggleGroup
        title="Transition type"
        hint="The cut between slides. Checked types rotate across transitions."
        options={HANDOFF_TRANSITIONS}
        enabled={transitions}
        onChange={onTransitionsChange}
      />
      <ToggleGroup
        title="Handoff style"
        hint="The yellow cue on top of the cut. Rotates independently of the transition type."
        options={HANDOFF_STYLES}
        enabled={styles}
        onChange={onStylesChange}
      />
    </div>
  )
}
