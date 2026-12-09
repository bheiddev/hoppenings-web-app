// Reel animation timing + per-kind styles. Every animation ends at the element's static
// position (opacity 1, no transform, no blur), so the last frame of a scene equals the slide
// and nothing overlaps once settled.
import { Easing, interpolate, spring } from 'remotion'
import type { Anim } from '../shared/templates'

/** Reel music bed tempo. */
export const MUSIC_BPM = 91
/** Choreography runs double-time on the music so motion stays punchy (2 grid beats per music beat). */
export const REEL_BPM = MUSIC_BPM * 2
export const REEL_FPS = 30
/** Exact frames per quarter-note; prefer beatsToFrames() over using this raw. */
export const BEAT_FRAMES = (REEL_FPS * 60) / REEL_BPM

export function beatsToFrames(beats: number): number {
  return Math.round(beats * BEAT_FRAMES)
}

/** Gap between choreography steps = 1 beat. */
export const ORDER_FRAMES = beatsToFrames(1)
/** One beat after the scene cut before the first hit. */
export const LEAD_FRAMES = beatsToFrames(1)
/** Element entrances resolve over 2 beats. */
export const DURATION = beatsToFrames(2)
/** Word-by-word on eighth notes. */
export const WORD_STAGGER = beatsToFrames(0.5)
export const WORD_DURATION = beatsToFrames(2)
/** Hold the finished slide for 1 bar (4 beats) + 0.5s before the next cut. */
export const HOLD_FRAMES = beatsToFrames(4) + Math.round(REEL_FPS * 0.5)
/** Scene crossfade length (2 beats). */
export const TRANSITION_FRAMES = beatsToFrames(2)
/** @deprecated zoom is continuous Ken Burns — kept for scene-length math if a tag slips through */
export const ZOOM_FRAMES = 1
export const ZOOM_FROM = 1

/** Cover open: loading CTA in, Also-today list build, then wipe. */
export const COVER_LOADING_FRAMES = Math.round(REEL_FPS * 0.25)
/** Hold before Also-today rows start so the open doesn’t feel mid-stream. */
export const COVER_LIST_DELAY_FRAMES = Math.round(REEL_FPS * 0.5)
export const COVER_LIST_FRAMES = Math.round(REEL_FPS * 1)
/** Cover wipe begins at 2.75s. Sequence length includes the overlapping transition. */
export const COVER_WIPE_AT_FRAMES = Math.round(REEL_FPS * 2.75)
/** Extra wait before the first transition starts. The cut itself stays the same length. */
export const COVER_FIRST_TRANSITION_DELAY_FRAMES = Math.round(REEL_FPS * 0.5)

/** Horizontal fly-in distance — starts fully off the 1080-wide slide. */
export const SLIDE_FROM_PX = 1100
/** Vertical rise — keep modest so rising elements don't cover neighbours mid-flight. */
export const RISE_FROM_PX = 28
export const WORDS_RISE_PX = 18
export const RISE_BLUR_PX = 8
export const WORDS_BLUR_PX = 12
export const POP_FROM = 0.62

const ease = Easing.bezier(0.22, 0.8, 0.28, 1) // soft landing, still moves along

export function startFrame(a: Anim): number {
  if (typeof a.at === 'number') return Math.max(0, Math.round(a.at))
  // Snap each order to the beat grid (avoids cumulative round-off from ORDER_FRAMES).
  return beatsToFrames(1 + a.order) + (a.offset ?? 0)
}

export function animDuration(a: Anim): number {
  return typeof a.duration === 'number' && a.duration > 0 ? Math.round(a.duration) : DURATION
}

/** 0 -> 1 progress of an animation that starts at `start` and lasts `dur` frames. */
export function progress(frame: number, start: number, dur = DURATION): number {
  return interpolate(frame, [start, start + dur], [0, 1], {
    easing: ease,
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  })
}

export interface AnimStyle {
  opacity?: number
  transform?: string
  filter?: string
  transformOrigin?: string
}

/** Only emit motion CSS while in progress — at rest return {} so layout matches the JPEG. */
function settle(p: number, mid: AnimStyle): AnimStyle {
  if (p >= 0.999) return {}
  return mid
}

/** Style to merge onto a tagged element at `frame` (not used for "words"; see wordStyle). */
export function animStyle(a: Anim, frame: number, fps: number): AnimStyle {
  const start = startFrame(a)
  const dur = animDuration(a)
  const p = progress(frame, start, dur)
  switch (a.kind) {
    case 'fade':
      return settle(p, { opacity: p })
    case 'rise':
      return settle(p, {
        opacity: p,
        transform: `translateY(${(1 - p) * RISE_FROM_PX}px)`,
        ...(1 - p > 0.04 ? { filter: `blur(${(1 - p) * RISE_BLUR_PX}px)` } : null),
      })
    case 'slide': {
      const from = a.dir === 'right' ? SLIDE_FROM_PX : -SLIDE_FROM_PX
      return settle(p, {
        opacity: p,
        transform: `translateX(${(1 - p) * from}px)`,
      })
    }
    case 'pop': {
      const s = spring({
        frame: frame - start,
        fps,
        config: { damping: 14, stiffness: 140, mass: 0.85 },
      })
      const scale = POP_FROM + (1 - POP_FROM) * Math.min(1, s)
      return settle(Math.min(1, p * 1.2), {
        opacity: Math.min(1, p * 1.35),
        transform: `scale(${scale})`,
      })
    }
    case 'pulse': {
      // Pop in, then keep a soft breathe so the cover doesn't go dead after the build.
      const local = frame - start
      if (local < 0) return { opacity: 0, transform: `scale(${POP_FROM})` }
      if (local < dur) {
        const s = spring({
          frame: local,
          fps,
          config: { damping: 14, stiffness: 220, mass: 0.7 },
        })
        const scale = POP_FROM + (1 - POP_FROM) * Math.min(1, s)
        return {
          opacity: Math.min(1, p * 1.35),
          transform: `scale(${scale})`,
        }
      }
      // Half-note pulse at reel tempo (one breathe cycle every 2 beats).
      const breathe = 1 + 0.028 * Math.sin(((local - dur) / BEAT_FRAMES) * Math.PI)
      return { transform: `scale(${breathe})` }
    }
    case 'wipe':
      return settle(p, {
        transform: `scaleX(${Math.max(0.001, p)})`,
        transformOrigin: 'left center',
      })
    case 'zoom': {
      // Slow Ken Burns — continuous, clipped by the img wrapper in toReact.
      const local = Math.max(0, frame - start)
      const scale = 1 + Math.min(0.1, local * 0.00028)
      return {
        transform: `scale(${scale})`,
        transformOrigin: 'center center',
      }
    }
    case 'focus': {
      // Blur → sharp settle (no continuous zoom). Slight overscale eases out with the blur.
      const blur = (1 - p) * 18
      const scale = 1.06 - 0.06 * p
      return settle(p, {
        opacity: Math.min(1, 0.35 + p * 0.65),
        transform: `scale(${scale})`,
        transformOrigin: 'center center',
        ...(blur > 0.05 ? { filter: `blur(${blur}px)` } : null),
      })
    }
    case 'marquee': {
      // Continuous loop — never settles. dir "right" = tiles drift left→right.
      const dist = Math.max(1, a.distance ?? 400)
      const speed = a.speed ?? 0.35
      const traveled = (frame * speed) % dist
      const x = a.dir === 'right' ? -dist + traveled : -traveled
      return { transform: `translateX(${x}px)` }
    }
    default:
      return {}
  }
}

/** Style for word `i` of a "words" animation: rise + blur-to-sharp, staggered. */
export function wordStyle(a: Anim, i: number, frame: number): AnimStyle {
  const p = progress(frame, startFrame(a) + i * WORD_STAGGER, WORD_DURATION)
  if (p >= 0.999) return {}
  const blur = (1 - p) * WORDS_BLUR_PX
  return {
    opacity: p,
    transform: `translateY(${(1 - p) * WORDS_RISE_PX}px)`,
    ...(blur > 0.05 ? { filter: `blur(${blur}px)` } : null),
  }
}

/** Frame at which the last tagged animation in a slide tree finishes. */
export function lastAnimEnd(node: unknown): number {
  let end = 0
  const walk = (n: unknown) => {
    if (Array.isArray(n)) return n.forEach(walk)
    if (!n || typeof n !== 'object') return
    const props = (n as { props?: Record<string, unknown> }).props ?? {}
    const a = props.anim as Anim | undefined
    if (a && a.kind !== 'zoom' && a.kind !== 'marquee' && a.kind !== 'cycle' && a.kind !== 'pulse') {
      const words =
        a.kind === 'words' && typeof props.children === 'string'
          ? (props.children as string).trim().split(/\s+/).length
          : 1
      const dur =
        a.kind === 'words'
          ? (words - 1) * WORD_STAGGER + WORD_DURATION
          : animDuration(a)
      end = Math.max(end, startFrame(a) + dur)
    }
    walk(props.children)
  }
  walk(node)
  return end
}

/** Scene length: every animation finished, plus a hold on the finished slide. */
export function sceneFrames(tree: unknown, min = 72): number {
  return Math.max(min, lastAnimEnd(tree) + HOLD_FRAMES)
}
