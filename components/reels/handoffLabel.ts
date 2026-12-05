import { DAYPART_META, daypartOf, type DaypartId } from './shared/slides'
import type { ReelSpec } from './SlideScene'

function daypartFromSpec(spec: ReelSpec): DaypartId | null {
  if (spec.kind === 'featured') return daypartOf(spec.item)
  if (spec.kind === 'chapter') return spec.daypart
  return null
}

/**
 * Yellow Next-blade copy for the cut into `next`.
 * When the upcoming slide starts a new daypart, announce it
 * ("In the morning", "This evening", …); otherwise keep "Next".
 */
export function handoffLabelForTransition(current: ReelSpec, next: ReelSpec): string {
  if (next.kind === 'chapter') return next.title

  const nextPart = daypartFromSpec(next)
  if (nextPart) {
    const curPart = daypartFromSpec(current)
    if (curPart !== nextPart) return DAYPART_META[nextPart].title
  }

  if (next.kind === 'promo') {
    return next.variant === 'tap_tracker' ? 'Free Beer?' : 'Get the app'
  }

  return 'Next'
}
