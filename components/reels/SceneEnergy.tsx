'use client'

/**
 * Punchy slide handoff: a full-height accent blade + NEXT cue that slam in
 * on the last beats and lead straight into the wipe transition.
 */
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { beatsToFrames } from './anim/timing'
import { DISPLAY } from './shared/templates'

const W = 1080
const H = 1920

export function SceneEnergy({
  accent,
  ink,
  durationInFrames,
  bridgeToNext = true,
}: {
  accent: string
  /** Text color on the accent blade (usually primary_dark). */
  ink: string
  /** This scene’s length — do not use composition duration from useVideoConfig. */
  durationInFrames: number
  bridgeToNext?: boolean
}) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()

  if (!bridgeToNext || durationInFrames <= 1) return null

  // Last 3 beats: blade expands L→R, then holds into the wipe.
  const handoffBeats = 3
  const start = Math.max(0, durationInFrames - beatsToFrames(handoffBeats))
  const local = frame - start
  if (local < 0) return null

  const p = interpolate(local, [0, beatsToFrames(2)], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  })

  const pop = spring({
    frame: local,
    fps,
    config: { damping: 14, stiffness: 160, mass: 0.7 },
  })

  // Blade covers most of the frame so the handoff is impossible to miss.
  const bladeW = Math.round(W * (0.22 + 0.78 * p))
  const labelOpacity = interpolate(local, [beatsToFrames(0.4), beatsToFrames(1.2)], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  })
  const labelScale = 0.82 + 0.18 * Math.min(1, pop)

  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      {/* Accent blade — grows from the left into the wipe */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: bladeW,
          height: H,
          backgroundColor: accent,
          boxShadow: `12px 0 48px rgba(0,0,0,0.35)`,
        }}
      />

      {/* NEXT cue rides the leading edge */}
      <div
        style={{
          position: 'absolute',
          left: Math.max(48, bladeW - 280),
          top: 0,
          height: H,
          width: 260,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          opacity: labelOpacity,
          transform: `scale(${labelScale})`,
          transformOrigin: 'center center',
          color: ink,
          fontFamily: DISPLAY,
          textTransform: 'uppercase',
          letterSpacing: '0.18em',
        }}
      >
        <div style={{ fontSize: 42, fontWeight: 700, marginBottom: 18, opacity: 0.85 }}>Next</div>
        <div
          style={{
            fontSize: 120,
            lineHeight: 0.85,
            fontWeight: 700,
            letterSpacing: '-0.04em',
          }}
        >
          ››
        </div>
      </div>
    </AbsoluteFill>
  )
}
