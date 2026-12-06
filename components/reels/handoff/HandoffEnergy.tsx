'use client'

/**
 * Yellow handoff variants — same job (cue the next cut), different design languages.
 */
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion'
import { Beer, ChevronsDown, ChevronsRight, ChevronsUp } from 'lucide-react'
import { beatsToFrames } from '../anim/timing'
import { DISPLAY } from '../shared/templates'
import type { HandoffStyleId } from './catalog'
import type { HandoffWipeFrom } from '../wipeDirection'

const W = 1080
const H = 1920
/** Extra lead so the overlay sits fully formed before the cut. */
export const HANDOFF_EARLY_SEC = 0.5

type Props = {
  accent: string
  ink: string
  durationInFrames: number
  bridgeToNext?: boolean
  handoffLabel?: string
  handoffStartFrame?: number
  wipeFrom?: HandoffWipeFrom
  styleId?: HandoffStyleId
}

function useHandoffLocal(
  durationInFrames: number,
  handoffStartFrame?: number,
) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const handoffBeats = 3
  const start = Math.max(
    0,
    typeof handoffStartFrame === 'number'
      ? Math.min(handoffStartFrame, durationInFrames - 1)
      : durationInFrames - beatsToFrames(handoffBeats) - Math.round(fps * HANDOFF_EARLY_SEC),
  )
  const local = frame - start
  const expandFrames = Math.max(4, Math.min(beatsToFrames(2), durationInFrames - start))
  const p =
    local < 0
      ? 0
      : interpolate(local, [0, expandFrames], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
  return { frame, local, p, expandFrames, active: local >= 0 }
}

function LabelBlock({
  label,
  ink,
  opacity,
  scale,
  size = 42,
  maxW = 420,
}: {
  label: string
  ink: string
  opacity: number
  scale: number
  size?: number
  maxW?: number
}) {
  return (
    <div
      style={{
        opacity,
        transform: `scale(${scale})`,
        transformOrigin: 'center center',
        color: ink,
        fontFamily: DISPLAY,
        textTransform: 'uppercase',
        letterSpacing: '0.12em',
        textAlign: 'center',
        fontSize: size,
        fontWeight: 700,
        lineHeight: 1.15,
        maxWidth: maxW,
      }}
    >
      {label}
    </div>
  )
}

function Blade({ accent, ink, label, wipeFrom, p, pop, labelOpacity }: {
  accent: string
  ink: string
  label: string
  wipeFrom: HandoffWipeFrom
  p: number
  pop: number
  labelOpacity: number
}) {
  const vertical = wipeFrom === 'top' || wipeFrom === 'bottom'
  const fromBottom = wipeFrom === 'bottom'
  const bladeSpan = 0.22 + 0.78 * p
  const bladeW = vertical ? W : Math.round(W * bladeSpan)
  const bladeH = vertical ? Math.round(H * bladeSpan) : H
  const labelBoxW = label.length > 12 ? 420 : 280
  const labelSize = label.length > 12 ? 36 : label.length > 6 ? 40 : 42
  const labelScale = 0.82 + 0.18 * Math.min(1, pop)

  const labelStyle = vertical
    ? {
        left: (W - labelBoxW) / 2,
        top: fromBottom ? Math.max(0, H - bladeH + 40) : Math.max(40, bladeH - 220),
        width: labelBoxW,
        height: 200,
      }
    : {
        left: Math.max(40, bladeW - labelBoxW - 24),
        top: 0,
        width: labelBoxW,
        height: H,
      }

  return (
    <>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: fromBottom ? H - bladeH : 0,
          width: bladeW,
          height: bladeH,
          backgroundColor: accent,
          boxShadow: vertical
            ? fromBottom
              ? '0 -12px 48px rgba(0,0,0,0.35)'
              : '0 12px 48px rgba(0,0,0,0.35)'
            : '12px 0 48px rgba(0,0,0,0.35)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          ...labelStyle,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <LabelBlock label={label} ink={ink} opacity={labelOpacity} scale={labelScale} size={labelSize} maxW={labelBoxW} />
        <div style={{ fontSize: 120, lineHeight: 0.85, fontWeight: 700, color: ink, marginTop: 12 }}>
          {wipeFrom === 'bottom' ? '↑↑' : wipeFrom === 'top' ? '↓↓' : '››'}
        </div>
      </div>
    </>
  )
}

function Stamp({ accent, ink, label, p, pop, labelOpacity }: {
  accent: string
  ink: string
  label: string
  p: number
  pop: number
  labelOpacity: number
}) {
  const size = Math.round(520 * (0.55 + 0.45 * Math.min(1, pop)))
  const rot = interpolate(p, [0, 1], [-18, 0])
  return (
    <div
      style={{
        position: 'absolute',
        left: (W - size) / 2,
        top: (H - size) / 2,
        width: size,
        height: size,
        borderRadius: '50%',
        backgroundColor: accent,
        border: `14px solid ${ink}`,
        boxShadow: '0 24px 64px rgba(0,0,0,0.45)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        transform: `rotate(${rot}deg) scale(${0.7 + 0.3 * p})`,
        opacity: Math.min(1, p * 1.4),
      }}
    >
      <div
        style={{
          position: 'absolute',
          inset: 28,
          borderRadius: '50%',
          border: `3px dashed ${ink}`,
          opacity: 0.35,
        }}
      />
      <LabelBlock label={label} ink={ink} opacity={labelOpacity} scale={1} size={label.length > 10 ? 34 : 44} />
      <div style={{ marginTop: 16, fontFamily: DISPLAY, fontSize: 22, letterSpacing: '0.2em', color: ink, opacity: 0.7 }}>
        HOPPENINGS
      </div>
    </div>
  )
}

function Ticker({ accent, ink, label, p, labelOpacity }: {
  accent: string
  ink: string
  label: string
  p: number
  labelOpacity: number
}) {
  const barH = Math.round(140 + 40 * p)
  const y = interpolate(p, [0, 1], [H, H - 420 - barH])
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: y,
        width: W,
        height: barH,
        backgroundColor: accent,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 28,
        boxShadow: '0 -16px 48px rgba(0,0,0,0.35)',
      }}
    >
      <ChevronsRight size={64} color={ink} strokeWidth={3} />
      <LabelBlock label={label} ink={ink} opacity={labelOpacity} scale={1} size={48} maxW={700} />
      <ChevronsRight size={64} color={ink} strokeWidth={3} />
    </div>
  )
}

function Shutter({ accent, ink, label, p, labelOpacity, pop }: {
  accent: string
  ink: string
  label: string
  p: number
  labelOpacity: number
  pop: number
}) {
  const band = Math.round(H * (0.12 + 0.28 * p))
  return (
    <>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: W,
          height: band,
          backgroundColor: accent,
          boxShadow: '0 12px 40px rgba(0,0,0,0.35)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 0,
          bottom: 0,
          width: W,
          height: band,
          backgroundColor: accent,
          boxShadow: '0 -12px 40px rgba(0,0,0,0.35)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: W,
          height: H,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'column',
          gap: 20,
        }}
      >
        <div
          style={{
            backgroundColor: accent,
            padding: '28px 48px',
            transform: `scale(${0.75 + 0.25 * Math.min(1, pop)})`,
            boxShadow: '0 16px 48px rgba(0,0,0,0.4)',
          }}
        >
          <LabelBlock label={label} ink={ink} opacity={labelOpacity} scale={1} size={44} />
        </div>
      </div>
    </>
  )
}

function Orbit({ accent, ink, label, p, labelOpacity, local, fps }: {
  accent: string
  ink: string
  label: string
  p: number
  labelOpacity: number
  local: number
  fps: number
}) {
  const spin = (local / fps) * 120
  const r = 280
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        opacity: Math.min(1, p * 1.5),
      }}
    >
      <div
        style={{
          width: r * 2,
          height: r * 2,
          borderRadius: '50%',
          border: `10px solid ${accent}`,
          transform: `rotate(${spin}deg) scale(${0.7 + 0.3 * p})`,
          position: 'relative',
          boxShadow: `0 0 0 4px ${ink}22, inset 0 0 0 4px ${ink}22`,
        }}
      >
        {[0, 90, 180, 270].map((deg) => (
          <div
            key={deg}
            style={{
              position: 'absolute',
              left: '50%',
              top: '50%',
              width: 28,
              height: 28,
              borderRadius: '50%',
              backgroundColor: accent,
              transform: `rotate(${deg}deg) translate(${r}px) rotate(-${deg}deg) translate(-50%, -50%)`,
              border: `3px solid ${ink}`,
            }}
          />
        ))}
      </div>
      <div style={{ position: 'absolute', textAlign: 'center' }}>
        <LabelBlock label={label} ink={accent} opacity={labelOpacity} scale={1} size={48} />
        <div style={{ marginTop: 12, fontFamily: DISPLAY, letterSpacing: '0.24em', color: accent, fontSize: 22, opacity: 0.8 }}>
          NEXT UP
        </div>
      </div>
    </div>
  )
}

function Chevrons({ accent, ink, label, p, labelOpacity, wipeFrom }: {
  accent: string
  ink: string
  label: string
  p: number
  labelOpacity: number
  wipeFrom: HandoffWipeFrom
}) {
  const Icon = wipeFrom === 'bottom' ? ChevronsUp : wipeFrom === 'top' ? ChevronsDown : ChevronsRight
  const x = wipeFrom === 'left' ? interpolate(p, [0, 1], [-200, 80]) : 0
  const y =
    wipeFrom === 'top'
      ? interpolate(p, [0, 1], [-160, 120])
      : wipeFrom === 'bottom'
        ? interpolate(p, [0, 1], [H + 80, H - 360])
        : H / 2 - 120
  return (
    <div
      style={{
        position: 'absolute',
        left: wipeFrom === 'left' ? x : (W - 720) / 2,
        top: y,
        width: wipeFrom === 'left' ? 720 : 720,
        display: 'flex',
        flexDirection: 'column',
        alignItems: wipeFrom === 'left' ? 'flex-start' : 'center',
        gap: 8,
      }}
    >
      <div style={{ display: 'flex', gap: 8, color: accent }}>
        {[0, 1, 2].map((i) => (
          <Icon
            key={i}
            size={140}
            strokeWidth={2.5}
            style={{ opacity: interpolate(p, [i * 0.15, i * 0.15 + 0.35], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) }}
          />
        ))}
      </div>
      <div
        style={{
          marginTop: 12,
          backgroundColor: accent,
          padding: '20px 36px',
          opacity: labelOpacity,
        }}
      >
        <LabelBlock label={label} ink={ink} opacity={1} scale={1} size={40} />
      </div>
    </div>
  )
}

function Toast({ accent, ink, label, p, pop, labelOpacity }: {
  accent: string
  ink: string
  label: string
  p: number
  pop: number
  labelOpacity: number
}) {
  const scale = 0.6 + 0.4 * Math.min(1, pop)
  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: W,
        height: H,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        opacity: Math.min(1, p * 1.6),
      }}
    >
      <div
        style={{
          transform: `scale(${scale})`,
          backgroundColor: accent,
          borderRadius: 999,
          padding: '36px 56px',
          display: 'flex',
          alignItems: 'center',
          gap: 28,
          boxShadow: '0 28px 64px rgba(0,0,0,0.45)',
          border: `6px solid ${ink}`,
        }}
      >
        <Beer size={72} color={ink} strokeWidth={2.2} />
        <LabelBlock label={label} ink={ink} opacity={labelOpacity} scale={1} size={44} maxW={480} />
      </div>
    </div>
  )
}

function Slash({ accent, ink, label, p, labelOpacity }: {
  accent: string
  ink: string
  label: string
  p: number
  labelOpacity: number
}) {
  const thick = Math.round(220 + 80 * p)
  return (
    <>
      <div
        style={{
          position: 'absolute',
          left: interpolate(p, [0, 1], [-W, -W * 0.15]),
          top: -H * 0.2,
          width: W * 1.6,
          height: thick,
          backgroundColor: accent,
          transform: 'rotate(-28deg)',
          transformOrigin: 'left center',
          boxShadow: '0 20px 60px rgba(0,0,0,0.4)',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: 80,
          top: H * 0.38,
          transform: 'rotate(-28deg)',
          opacity: labelOpacity,
        }}
      >
        <LabelBlock label={label} ink={ink} opacity={1} scale={1} size={52} maxW={500} />
        <div style={{ marginTop: 10, fontFamily: DISPLAY, color: ink, letterSpacing: '0.2em', fontSize: 24, opacity: 0.75 }}>
          KEEP SCROLLING
        </div>
      </div>
    </>
  )
}

function TypeSlam({ accent, label, p, pop }: {
  accent: string
  label: string
  p: number
  pop: number
}) {
  const words = label.split(/\s+/).filter(Boolean)
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 64,
        opacity: Math.min(1, p * 1.8),
      }}
    >
      {words.map((w, i) => (
        <div
          key={`${w}-${i}`}
          style={{
            fontFamily: DISPLAY,
            fontSize: words.length > 2 ? 96 : 128,
            lineHeight: 0.92,
            letterSpacing: '0.02em',
            textTransform: 'uppercase',
            color: accent,
            textShadow: `0 0 0 ${accent}, 6px 6px 0 rgba(0,0,0,0.35)`,
            transform: `translateY(${(1 - Math.min(1, pop)) * (40 + i * 12)}px)`,
            WebkitTextStroke: `3px ${accent}`,
          }}
        >
          {w}
        </div>
      ))}
    </div>
  )
}

function FramePulse({ accent, ink, label, p, labelOpacity, local }: {
  accent: string
  ink: string
  label: string
  p: number
  labelOpacity: number
  local: number
}) {
  const inset = Math.round(28 + 10 * Math.sin(local / 6))
  const border = Math.round(10 + 6 * p)
  return (
    <>
      <div
        style={{
          position: 'absolute',
          left: inset,
          top: inset,
          right: inset,
          bottom: inset,
          border: `${border}px solid ${accent}`,
          boxShadow: `inset 0 0 0 4px ${ink}33, 0 0 48px ${accent}55`,
          opacity: Math.min(1, p * 1.4),
          pointerEvents: 'none',
        }}
      />
      <div
        style={{
          position: 'absolute',
          right: 72,
          top: 220,
          backgroundColor: accent,
          padding: '22px 32px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-end',
          gap: 8,
          opacity: labelOpacity,
          boxShadow: '0 16px 40px rgba(0,0,0,0.4)',
        }}
      >
        <div style={{ fontFamily: DISPLAY, fontSize: 20, letterSpacing: '0.22em', color: ink, opacity: 0.7 }}>
          UP NEXT
        </div>
        <LabelBlock label={label} ink={ink} opacity={1} scale={1} size={36} maxW={320} />
      </div>
    </>
  )
}

export function HandoffEnergy({
  accent,
  ink,
  durationInFrames,
  bridgeToNext = true,
  handoffLabel = 'Next',
  handoffStartFrame,
  wipeFrom = 'left',
  styleId = 'blade',
}: Props) {
  const { fps } = useVideoConfig()
  const { local, p, active } = useHandoffLocal(durationInFrames, handoffStartFrame)

  if (!bridgeToNext || durationInFrames <= 1 || !active) return null

  const pop = spring({
    frame: local,
    fps,
    config: { damping: 14, stiffness: 160, mass: 0.7 },
  })
  const labelOpacity = interpolate(local, [beatsToFrames(0.4), beatsToFrames(1.2)], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  })
  const label = (handoffLabel || 'Next').trim() || 'Next'

  const common = { accent, ink, label, p, pop, labelOpacity, wipeFrom }

  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      {styleId === 'blade' ? <Blade {...common} /> : null}
      {styleId === 'stamp' ? (
        <Stamp
          {...common}
          p={Math.min(1, p * 2)}
          pop={spring({ frame: local, fps, config: { damping: 12, stiffness: 320, mass: 0.5 } })}
          labelOpacity={interpolate(local, [beatsToFrames(0.15), beatsToFrames(0.6)], [0, 1], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          })}
        />
      ) : null}
      {styleId === 'ticker' ? <Ticker {...common} /> : null}
      {styleId === 'shutter' ? <Shutter {...common} /> : null}
      {styleId === 'orbit' ? <Orbit {...common} local={local} fps={fps} /> : null}
      {styleId === 'chevrons' ? <Chevrons {...common} /> : null}
      {styleId === 'toast' ? <Toast {...common} /> : null}
      {styleId === 'slash' ? <Slash {...common} /> : null}
      {styleId === 'type_slam' ? <TypeSlam accent={accent} label={label} p={p} pop={pop} /> : null}
      {styleId === 'frame' ? <FramePulse {...common} local={local} /> : null}
    </AbsoluteFill>
  )
}
