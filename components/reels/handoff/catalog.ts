/**
 * Yellow handoff design directions — explore via reel panel checkboxes.
 * Checked styles rotate across transitions; unchecked are skipped.
 */
export const HANDOFF_STYLE_IDS = [
  'blade',
  'stamp',
  'ticker',
  'shutter',
  'orbit',
  'chevrons',
  'toast',
  'slash',
  'type_slam',
  'frame',
] as const

export type HandoffStyleId = (typeof HANDOFF_STYLE_IDS)[number]

export type HandoffStyleMeta = {
  id: HandoffStyleId
  name: string
  blurb: string
  /** lucide icon name key for the admin checkbox row */
  icon: 'PanelLeft' | 'Stamp' | 'RectangleHorizontal' | 'Rows2' | 'CircleDot' | 'ChevronsRight' | 'Beer' | 'Slash' | 'Type' | 'Frame'
}

export const HANDOFF_STYLES: HandoffStyleMeta[] = [
  {
    id: 'blade',
    name: 'Blade swipe',
    blurb: 'Full-height gold panel expands into the wipe (current).',
    icon: 'PanelLeft',
  },
  {
    id: 'stamp',
    name: 'Brewery stamp',
    blurb: 'Circular gold seal stamps in with the cue.',
    icon: 'Stamp',
  },
  {
    id: 'ticker',
    name: 'Bottom ticker',
    blurb: 'Thin gold bar rises from the chrome with marching type.',
    icon: 'RectangleHorizontal',
  },
  {
    id: 'shutter',
    name: 'Shutter close',
    blurb: 'Top + bottom gold bars slam toward the middle. Skipped on Flip cuts.',
    icon: 'Rows2',
  },
  {
    id: 'orbit',
    name: 'Orbit ring',
    blurb: 'Gold ring + dots orbit around a centered cue.',
    icon: 'CircleDot',
  },
  {
    id: 'chevrons',
    name: 'Chevron march',
    blurb: 'Giant ››› stack marches across the frame.',
    icon: 'ChevronsRight',
  },
  {
    id: 'toast',
    name: 'Toast pill',
    blurb: 'Beer mug + pill badge — craft toast energy.',
    icon: 'Beer',
  },
  {
    id: 'slash',
    name: 'Diagonal slash',
    blurb: 'Gold band cuts corner-to-corner into the wipe.',
    icon: 'Slash',
  },
  {
    id: 'type_slam',
    name: 'Type slam',
    blurb: 'Oversized wordmark only — no panel, just type.',
    icon: 'Type',
  },
  {
    id: 'frame',
    name: 'Frame pulse',
    blurb: 'Gold 9:16 frame pulses; cue sits in a corner badge.',
    icon: 'Frame',
  },
]

export const DEFAULT_HANDOFF_STYLES: HandoffStyleId[] = ['blade']

/**
 * Scene cut types — the actual move between slides, independent of the yellow overlay.
 */
export const HANDOFF_TRANSITION_IDS = [
  'wipe',
  'iris',
  'slide_up',
  'flip',
  'clock',
  'push',
  'flash_cut',
  'diagonal',
  'fade',
  'cube',
] as const

export type HandoffTransitionId = (typeof HANDOFF_TRANSITION_IDS)[number]

export type HandoffTransitionMeta = {
  id: HandoffTransitionId
  name: string
  blurb: string
  icon: 'ArrowRight' | 'Aperture' | 'ArrowUp' | 'FlipVertical2' | 'Clock' | 'MoveRight' | 'Zap' | 'MoveDiagonal' | 'Blend' | 'Box'
}

export const HANDOFF_TRANSITIONS: HandoffTransitionMeta[] = [
  { id: 'wipe', name: 'Wipe', blurb: 'Hard edge from the left.', icon: 'ArrowRight' },
  { id: 'iris', name: 'Iris', blurb: 'Circle opens from the center.', icon: 'Aperture' },
  { id: 'slide_up', name: 'Slide up', blurb: 'Next slide pushes up from the bottom.', icon: 'ArrowUp' },
  { id: 'flip', name: 'Flip', blurb: 'Card flips over the top edge.', icon: 'FlipVertical2' },
  { id: 'clock', name: 'Clock wipe', blurb: 'Radial sweep like a clock hand.', icon: 'Clock' },
  { id: 'push', name: 'Push', blurb: 'Next slide shoves the current one off to the right.', icon: 'MoveRight' },
  { id: 'flash_cut', name: 'Flash cut', blurb: 'Punch-in cut with a gold flash.', icon: 'Zap' },
  { id: 'diagonal', name: 'Diagonal wipe', blurb: 'Wipe from the top-left corner.', icon: 'MoveDiagonal' },
  { id: 'fade', name: 'Crossfade', blurb: 'Soft dissolve between slides.', icon: 'Blend' },
  { id: 'cube', name: 'Cube', blurb: '3D cube turn from the right.', icon: 'Box' },
]

export const DEFAULT_HANDOFF_TRANSITIONS: HandoffTransitionId[] = ['wipe']

function pickRotating<T extends string>(
  enabled: readonly T[] | null | undefined,
  valid: readonly T[],
  fallback: T[],
  index: number,
): T {
  const list = (enabled ?? []).filter((id) => valid.includes(id))
  const safe = list.length ? list : fallback
  return safe[index % safe.length]!
}

/** Overlay styles whose motion fights a given cut — the rotation skips them on that cut. */
export const HANDOFF_STYLE_CLASHES: Partial<Record<HandoffTransitionId, HandoffStyleId[]>> = {
  flip: ['shutter'],
}

export function pickHandoffStyle(
  enabled: HandoffStyleId[] | null | undefined,
  transitionIndex: number,
  transition?: HandoffTransitionId,
): HandoffStyleId {
  const picked = pickRotating(enabled, HANDOFF_STYLE_IDS, DEFAULT_HANDOFF_STYLES, transitionIndex)
  const clashes = transition ? HANDOFF_STYLE_CLASHES[transition] : undefined
  if (!clashes?.includes(picked)) return picked
  const list = (enabled ?? []).filter((id) => HANDOFF_STYLE_IDS.includes(id))
  const safe = list.length ? list : DEFAULT_HANDOFF_STYLES
  const start = safe.indexOf(picked)
  for (let step = 1; step < safe.length; step++) {
    const candidate = safe[(start + step) % safe.length]!
    if (!clashes.includes(candidate)) return candidate
  }
  // Only clashing styles are checked: fall back to the blade, which follows any cut direction.
  return 'blade'
}

export function pickHandoffTransition(
  enabled: HandoffTransitionId[] | null | undefined,
  transitionIndex: number,
): HandoffTransitionId {
  return pickRotating(enabled, HANDOFF_TRANSITION_IDS, DEFAULT_HANDOFF_TRANSITIONS, transitionIndex)
}
