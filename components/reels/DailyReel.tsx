'use client'

// The reel: one SlideScene per slide spec, joined with beat-timed transitions
// whose move matches the chosen yellow handoff style.
import './fonts.css'
import type { ReactNode } from 'react'
import { AbsoluteFill, interpolate, useVideoConfig } from 'remotion'
import { Audio } from '@remotion/media'
import { linearTiming, TransitionSeries } from '@remotion/transitions'
import type { Brand } from './shared/templates'
import {
  BEAT_FRAMES,
  COVER_FIRST_TRANSITION_DELAY_FRAMES,
  TRANSITION_FRAMES as BEAT_TRANSITION_FRAMES,
} from './anim/timing'
import { handoffLabelForTransition, reelSpansMultipleDays } from './handoffLabel'
import {
  DEFAULT_HANDOFF_STYLES,
  DEFAULT_HANDOFF_TRANSITIONS,
  handoffCut,
  pickHandoffStyle,
  pickHandoffTransition,
  type HandoffStyleId,
  type HandoffTransitionId,
} from './handoff'
import { sceneDuration, SlideScene, type ReelSpec } from './SlideScene'
import { WaitForFonts } from './WaitForFonts'

export const FPS = 30
export const REEL_WIDTH = 1080
export const REEL_HEIGHT = 1920
export const TRANSITION_FRAMES = BEAT_TRANSITION_FRAMES

/** Licensed AudioJungle bed (91 BPM) — goes into every exported reel. */
export const REEL_AUDIO_SRC = '/assets/audio/reel-track.mp3'
const AUDIO_FADE_OUT_FRAMES = FPS

export interface DailyReelProps {
  specs: ReelSpec[] // from prepareSpecs(post.slide_specs)
  brand: Brand // from brandFromRow(brand_profiles row)
  /** Checked yellow overlay styles — rotate across transitions. */
  handoffStyles?: HandoffStyleId[]
  /** Checked scene cut types — rotate independently of the overlay. */
  handoffTransitions?: HandoffTransitionId[]
}

/**
 * Sequence lengths stretched so every scene starts (and every cut begins) on the
 * music's beat grid. Each scene only ever grows, never shrinks.
 */
export function beatSnappedDurations({ specs, brand }: DailyReelProps): number[] {
  let startBeat = 0
  return specs.map((spec, i) => {
    const raw = sceneDuration(spec, brand)
    const start = Math.round(startBeat * BEAT_FRAMES)
    if (i === specs.length - 1) {
      return Math.round(Math.ceil((start + raw) / BEAT_FRAMES - 1e-6) * BEAT_FRAMES) - start
    }
    const nextBeat = Math.ceil((start + raw - TRANSITION_FRAMES) / BEAT_FRAMES - 1e-6)
    startBeat = nextBeat
    const snapped = Math.round(nextBeat * BEAT_FRAMES) - start + TRANSITION_FRAMES
    // Opening slide: wait another 0.5s before the first transition comes in.
    if (i === 0 && spec.kind === 'cover') return snapped + COVER_FIRST_TRANSITION_DELAY_FRAMES
    return snapped
  })
}

/** Total frames: scenes minus the overlap of each transition. */
export function reelDuration(props: DailyReelProps): number {
  if (!props.specs.length) return FPS
  const scenes = beatSnappedDurations(props).reduce((sum, d) => sum + d, 0)
  return Math.max(FPS, scenes - TRANSITION_FRAMES * Math.max(0, props.specs.length - 1))
}

function ReelAudio() {
  const { durationInFrames } = useVideoConfig()
  return (
    <Audio
      src={REEL_AUDIO_SRC}
      loop
      loopVolumeCurveBehavior="extend"
      volume={(f) =>
        interpolate(f, [durationInFrames - AUDIO_FADE_OUT_FRAMES, durationInFrames], [1, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      }
    />
  )
}

export function DailyReel({
  specs,
  brand,
  handoffStyles = DEFAULT_HANDOFF_STYLES,
  handoffTransitions = DEFAULT_HANDOFF_TRANSITIONS,
}: DailyReelProps) {
  const children: ReactNode[] = []
  const durations = beatSnappedDurations({ specs, brand })
  const multiDay = reelSpansMultipleDays(specs)
  specs.forEach((spec, i) => {
    const isLast = i === specs.length - 1
    const next = !isLast ? specs[i + 1] : null
    const handoffLabel = next ? handoffLabelForTransition(spec, next, multiDay) : 'Next'
    const transition = pickHandoffTransition(handoffTransitions, i)
    const handoffStyle = pickHandoffStyle(handoffStyles, i, transition)
    const cut = handoffCut(transition, brand.colors.accent)
    children.push(
      <TransitionSeries.Sequence key={`s${i}`} durationInFrames={durations[i]!}>
        <SlideScene
          spec={spec}
          brand={brand}
          bridgeToNext={!isLast}
          handoffLabel={handoffLabel}
          handoffWipeFrom={cut.wipeFrom}
          handoffStyle={handoffStyle}
          sequenceFrames={durations[i]}
        />
      </TransitionSeries.Sequence>
    )
    if (!isLast) {
      children.push(
        <TransitionSeries.Transition
          key={`t${i}`}
          presentation={cut.presentation}
          timing={linearTiming({ durationInFrames: TRANSITION_FRAMES })}
        />
      )
    }
  })

  return (
    <WaitForFonts>
      <AbsoluteFill
        style={{
          backgroundColor: brand.colors.primary_dark,
          overflow: 'hidden',
        }}
      >
        {specs.length === 0 ? null : <TransitionSeries>{children}</TransitionSeries>}
        {specs.length === 0 ? null : <ReelAudio />}
      </AbsoluteFill>
    </WaitForFonts>
  )
}
