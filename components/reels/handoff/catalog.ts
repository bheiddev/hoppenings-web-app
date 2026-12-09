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
    blurb: 'Gold panel expands in.',
    icon: 'PanelLeft',
  },
  {
    id: 'stamp',
    name: 'Brewery stamp',
    blurb: 'Circular gold seal.',
    icon: 'Stamp',
  },
  {
    id: 'ticker',
    name: 'Bottom ticker',
    blurb: 'Gold bar with type.',
    icon: 'RectangleHorizontal',
  },
  {
    id: 'shutter',
    name: 'Shutter close',
    blurb: 'Bars slam shut. Skipped on Flip.',
    icon: 'Rows2',
  },
  {
    id: 'orbit',
    name: 'Orbit ring',
    blurb: 'Ring around the cue.',
    icon: 'CircleDot',
  },
  {
    id: 'chevrons',
    name: 'Chevron march',
    blurb: 'Chevrons march across.',
    icon: 'ChevronsRight',
  },
  {
    id: 'toast',
    name: 'Toast pill',
    blurb: 'Mug and pill badge.',
    icon: 'Beer',
  },
  {
    id: 'slash',
    name: 'Diagonal slash',
    blurb: 'Band corner to corner.',
    icon: 'Slash',
  },
  {
    id: 'type_slam',
    name: 'Type slam',
    blurb: 'Type only.',
    icon: 'Type',
  },
  {
    id: 'frame',
    name: 'Frame pulse',
    blurb: 'Pulsing gold frame.',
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
  { id: 'wipe', name: 'Wipe', blurb: 'From the left.', icon: 'ArrowRight' },
  { id: 'iris', name: 'Iris', blurb: 'Circle from center.', icon: 'Aperture' },
  { id: 'slide_up', name: 'Slide up', blurb: 'Up from the bottom.', icon: 'ArrowUp' },
  { id: 'flip', name: 'Flip', blurb: 'Over the top edge.', icon: 'FlipVertical2' },
  { id: 'clock', name: 'Clock wipe', blurb: 'Radial sweep.', icon: 'Clock' },
  { id: 'push', name: 'Push', blurb: 'Shoves the slide off.', icon: 'MoveRight' },
  { id: 'flash_cut', name: 'Flash cut', blurb: 'Gold flash.', icon: 'Zap' },
  { id: 'diagonal', name: 'Diagonal wipe', blurb: 'From the top-left.', icon: 'MoveDiagonal' },
  { id: 'fade', name: 'Crossfade', blurb: 'Soft dissolve.', icon: 'Blend' },
  { id: 'cube', name: 'Cube', blurb: '3D turn.', icon: 'Box' },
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
