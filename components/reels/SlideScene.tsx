'use client'

// Reel scenes use dedicated 9:16 layouts (layouts/reelTemplates.ts).
// Carousel JPEGs stay on supabase/functions/_shared/templates.ts — do not couple them.
import { useMemo } from 'react'
import { AbsoluteFill, Img, interpolate, useCurrentFrame, useVideoConfig } from 'remotion'
import { PROMO_DEMO_DURATION_SEC } from '../../supabase/functions/_shared/promoAssets'
import type { SlideSpec } from './shared/slides'
import type { Brand } from './shared/templates'
import { renderReelElement, REEL_LAYOUT_H, REEL_LAYOUT_W } from './layouts/reelTemplates'
import { toReact } from './anim/toReact'
import { DURATION, LEAD_FRAMES, sceneFrames } from './anim/timing'
import { SceneEnergy } from './SceneEnergy'

/** Matches DailyReel FPS — kept local to avoid a circular import. */
const REEL_FPS = 30

export const REEL_W = REEL_LAYOUT_W
export const REEL_H = REEL_LAYOUT_H

export type ReelSpec = SlideSpec | { kind: 'static'; url: string }

/** The reel layout tree for a spec (null for static promo images). */
export function slideTree(spec: ReelSpec, brand: Brand) {
  return spec.kind === 'static' ? null : renderReelElement(brand, spec)
}

/** Frames this scene needs: all of its animations plus a short hold. */
export function sceneDuration(spec: ReelSpec, brand: Brand): number {
  const tree = slideTree(spec, brand)
  // Static promos: a bit longer so the fade-in + hold reads clearly.
  const animFrames = tree ? sceneFrames(tree) : 90
  // Paid Ad demos: fixed scene length so preview/export loop cleanly.
  if (spec.kind === 'promo') {
    const hasDemo =
      (spec.variant === 'tap_tracker' && brand.promoAssets?.demoTapTracker) ||
      (spec.variant === 'app' && brand.promoAssets?.demoApp)
    if (hasDemo) {
      return Math.ceil(PROMO_DEMO_DURATION_SEC[spec.variant] * REEL_FPS)
    }
  }
  return animFrames
}

export function SlideScene({
  spec,
  brand,
  animate = true,
  bridgeToNext = true,
}: {
  spec: ReelSpec
  brand: Brand
  /** Set false for static JPEG overlay QA. */
  animate?: boolean
  /** When false (last scene), skip the exit wipe foreshadow. */
  bridgeToNext?: boolean
}) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const tree = useMemo(() => slideTree(spec, brand), [spec, brand])
  const durationInFrames = useMemo(() => sceneDuration(spec, brand), [spec, brand])

  const bg =
    (tree?.props?.style as React.CSSProperties | undefined)?.backgroundColor ??
    brand.colors.primary_dark

  const staticOpacity =
    animate === false
      ? 1
      : interpolate(frame, [LEAD_FRAMES, LEAD_FRAMES + DURATION], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })

  return (
    <AbsoluteFill style={{ backgroundColor: bg as string }}>
      {tree ? (
        toReact(tree as never, { frame, fps, animate })
      ) : (
        <Img
          src={(spec as { url: string }).url}
          style={{
            width: REEL_W,
            height: REEL_H,
            objectFit: 'contain',
            objectPosition: 'center center',
            opacity: staticOpacity,
          }}
        />
      )}
      {animate !== false ? (
        <SceneEnergy
          accent={brand.colors.accent}
          ink={brand.colors.primary_dark}
          durationInFrames={durationInFrames}
          bridgeToNext={bridgeToNext}
        />
      ) : null}
    </AbsoluteFill>
  )
}
