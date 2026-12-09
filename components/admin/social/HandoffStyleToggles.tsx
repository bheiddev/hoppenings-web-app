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

function toggleId<T extends string>(enabled: T[], id: T): T[] {
  if (enabled.includes(id)) {
    const next = enabled.filter((x) => x !== id)
    return next.length ? next : enabled
  }
  return [...enabled, id]
}

function OptionCell<T extends string>({
  option,
  on,
  onToggle,
}: {
  option: Option<T>
  on: boolean
  onToggle: () => void
}) {
  const Icon = ICONS[option.icon]
  return (
    <label
      className="flex items-center gap-2 rounded border px-2 py-1.5 cursor-pointer min-w-0"
      style={{
        borderColor: on ? Colors.accent : Colors.dividerLight,
        backgroundColor: on ? '#FFF9E0' : Colors.surface,
      }}
    >
      <input type="checkbox" checked={on} onChange={onToggle} />
      {Icon ? (
        <Icon
          size={16}
          className="shrink-0"
          style={{ color: on ? Colors.primaryDark : Colors.textMuted }}
          strokeWidth={2.2}
        />
      ) : null}
      <span className="min-w-0">
        <span className="block text-xs font-semibold truncate" style={{ color: Colors.textDark }}>
          {option.name}
        </span>
        <span className="block text-[10px] leading-tight truncate" style={{ color: Colors.textSecondary }}>
          {option.blurb}
        </span>
      </span>
    </label>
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
  const rows = Math.max(HANDOFF_TRANSITIONS.length, HANDOFF_STYLES.length)

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-1.5">
        <div className="min-w-0">
          <div
            className="text-xs font-semibold uppercase tracking-wide"
            style={{ color: Colors.textDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            Transition type
          </div>
          <p className="text-[10px]" style={{ color: Colors.textMuted }}>
            Cuts rotate.{' '}
            <button
              type="button"
              className="font-medium underline"
              style={{ color: Colors.primary }}
              onClick={() => onTransitionsChange(HANDOFF_TRANSITIONS.map((o) => o.id))}
            >
              All
            </button>
          </p>
        </div>
        <div className="min-w-0">
          <div
            className="text-xs font-semibold uppercase tracking-wide"
            style={{ color: Colors.textDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            Handoff style
          </div>
          <p className="text-[10px]" style={{ color: Colors.textMuted }}>
            Yellow cue, on its own.{' '}
            <button
              type="button"
              className="font-medium underline"
              style={{ color: Colors.primary }}
              onClick={() => onStylesChange(HANDOFF_STYLES.map((o) => o.id))}
            >
              All
            </button>
          </p>
        </div>
      </div>

      <div className="grid gap-1.5">
        {Array.from({ length: rows }, (_, i) => {
          const transition = HANDOFF_TRANSITIONS[i]
          const style = HANDOFF_STYLES[i]
          return (
            <div key={transition?.id ?? style?.id ?? i} className="grid grid-cols-2 gap-1.5">
              {transition ? (
                <OptionCell
                  option={transition}
                  on={transitions.includes(transition.id)}
                  onToggle={() => onTransitionsChange(toggleId(transitions, transition.id))}
                />
              ) : (
                <div />
              )}
              {style ? (
                <OptionCell
                  option={style}
                  on={styles.includes(style.id)}
                  onToggle={() => onStylesChange(toggleId(styles, style.id))}
                />
              ) : (
                <div />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
