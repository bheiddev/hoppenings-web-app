'use client'

// The reel: one SlideScene per slide spec, joined with beat-timed transitions
// whose move matches the chosen yellow handoff style.
import './fonts.css'
import type { ReactNode } from 'react'
import { AbsoluteFill } from 'remotion'
import { linearTiming, TransitionSeries } from '@remotion/transitions'
import type { Brand } from './shared/templates'
import { TRANSITION_FRAMES as BEAT_TRANSITION_FRAMES } from './anim/timing'
import { handoffLabelForTransition } from './handoffLabel'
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

export interface DailyReelProps {
  specs: ReelSpec[] // from prepareSpecs(post.slide_specs)
  brand: Brand // from brandFromRow(brand_profiles row)
  /** Checked yellow overlay styles — rotate across transitions. */
  handoffStyles?: HandoffStyleId[]
  /** Checked scene cut types — rotate independently of the overlay. */
  handoffTransitions?: HandoffTransitionId[]
}

/** Total frames: scenes minus the overlap of each transition. */
export function reelDuration({ specs, brand }: DailyReelProps): number {
  if (!specs.length) return FPS
  const scenes = specs.reduce((sum, s) => sum + sceneDuration(s, brand), 0)
  return Math.max(FPS, scenes - TRANSITION_FRAMES * Math.max(0, specs.length - 1))
}

export function DailyReel({
  specs,
  brand,
  handoffStyles = DEFAULT_HANDOFF_STYLES,
  handoffTransitions = DEFAULT_HANDOFF_TRANSITIONS,
}: DailyReelProps) {
  const children: ReactNode[] = []
  specs.forEach((spec, i) => {
    const isLast = i === specs.length - 1
    const next = !isLast ? specs[i + 1] : null
    const handoffLabel = next ? handoffLabelForTransition(spec, next) : 'Next'
    const handoffStyle = pickHandoffStyle(handoffStyles, i)
    const cut = handoffCut(pickHandoffTransition(handoffTransitions, i), brand.colors.accent)
    children.push(
      <TransitionSeries.Sequence key={`s${i}`} durationInFrames={sceneDuration(spec, brand)}>
        <SlideScene
          spec={spec}
          brand={brand}
          bridgeToNext={!isLast}
          handoffLabel={handoffLabel}
          handoffWipeFrom={cut.wipeFrom}
          handoffStyle={handoffStyle}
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
      </AbsoluteFill>
    </WaitForFonts>
  )
}
