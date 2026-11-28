'use client'

// One reel scene = the same 1080×1350 (4:5) slide as the carousel JPEG, anchored near the
// bottom of the 9:16 frame so the CTA isn’t stranded above a large letterbox dead zone.
import { useMemo } from 'react'
import { AbsoluteFill, Img, interpolate, useCurrentFrame, useVideoConfig } from 'remotion'
import { PROMO_DEMO_DURATION_SEC } from '../../supabase/functions/_shared/promoAssets'
import type { SlideSpec } from './shared/slides'
import { HEIGHT, renderSlideElement, WIDTH, type Brand } from './shared/templates'
import { toReact } from './anim/toReact'
import { DURATION, HOLD_FRAMES, LEAD_FRAMES, sceneFrames } from './anim/timing'

/** Matches DailyReel FPS — kept local to avoid a circular import. */
const REEL_FPS = 30

export const REEL_W = 1080
export const REEL_H = 1920

/** Clearance above IG / player chrome so the slide CTA isn’t covered. */
export const REEL_BOTTOM_INSET = 48

export type ReelSpec = SlideSpec | { kind: 'static'; url: string }

/** Top offset: pin the 4:5 slide to the bottom of the reel (letterbox lives above). */
export function slideTopInReel(): number {
  return REEL_H - HEIGHT - REEL_BOTTOM_INSET
}

/** The slide tree for a spec (null for static promo images). Always the 4:5 layout. */
export function slideTree(spec: ReelSpec, brand: Brand) {
  return spec.kind === 'static' ? null : renderSlideElement(brand, spec)
}

/** Frames this scene needs: all of its animations plus a short hold. */
export function sceneDuration(spec: ReelSpec, brand: Brand): number {
  const tree = slideTree(spec, brand)
  // Static promos: a bit longer so the fade-in + hold reads clearly.
  const animFrames = tree ? sceneFrames(tree) : 90
  // Paid Ad demos: keep the scene long enough to play the full screen recording.
  if (spec.kind === 'promo') {
    const hasDemo =
      (spec.variant === 'tap_tracker' && brand.promoAssets?.demoTapTracker) ||
      (spec.variant === 'app' && brand.promoAssets?.demoApp)
    if (hasDemo) {
      const sec = PROMO_DEMO_DURATION_SEC[spec.variant]
      return Math.max(animFrames, Math.ceil(sec * REEL_FPS) + HOLD_FRAMES)
    }
  }
  return animFrames
}

export function SlideScene({
  spec,
  brand,
  animate = true,
}: {
  spec: ReelSpec
  brand: Brand
  /** Set false for static JPEG overlay QA. */
  animate?: boolean
}) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const tree = useMemo(() => slideTree(spec, brand), [spec, brand])
  const top = slideTopInReel()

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
      <div
        style={{
          position: 'absolute',
          top,
          left: 0,
          width: WIDTH,
          height: HEIGHT,
          // visible so Paid Ad negative top offsets can pull content into the letterbox
          overflow: 'visible',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {tree ? (
          toReact(tree as never, { frame, fps, animate })
        ) : (
          <Img
            src={(spec as { url: string }).url}
            style={{
              width: WIDTH,
              height: HEIGHT,
              objectFit: 'contain',
              objectPosition: 'center center',
              opacity: staticOpacity,
            }}
          />
        )}
      </div>
    </AbsoluteFill>
  )
}
