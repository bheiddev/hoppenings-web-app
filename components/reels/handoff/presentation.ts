import type { TransitionPresentation } from '@remotion/transitions'
import { clockWipe } from '@remotion/transitions/clock-wipe'
import { cube } from '@remotion/transitions/cube'
import { fade } from '@remotion/transitions/fade'
import { flip } from '@remotion/transitions/flip'
import { iris } from '@remotion/transitions/iris'
import { pushCut } from '@remotion/transitions/push-cut'
import { slide } from '@remotion/transitions/slide'
import { wipe } from '@remotion/transitions/wipe'
import type { HandoffWipeFrom } from '../wipeDirection'
import type { HandoffTransitionId } from './catalog'

const W = 1080
const H = 1920

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyPresentation = TransitionPresentation<any>

export type HandoffCut = {
  presentation: AnyPresentation
  /** Direction the overlay should foreshadow. */
  wipeFrom: HandoffWipeFrom
}

export function handoffCut(transition: HandoffTransitionId, accent: string): HandoffCut {
  switch (transition) {
    case 'wipe':
      return { presentation: wipe({ direction: 'from-left' }), wipeFrom: 'left' }
    case 'iris':
      return { presentation: iris({ width: W, height: H }), wipeFrom: 'left' }
    case 'slide_up':
      return { presentation: slide({ direction: 'from-bottom' }), wipeFrom: 'bottom' }
    case 'flip':
      return { presentation: flip({ direction: 'from-top' }), wipeFrom: 'top' }
    case 'clock':
      return { presentation: clockWipe({ width: W, height: H }), wipeFrom: 'left' }
    case 'push':
      return { presentation: slide({ direction: 'from-left' }), wipeFrom: 'left' }
    case 'flash_cut':
      return {
        presentation: pushCut({ flashColor: accent, flashOpacity: 0.9, flashFrames: 4 }),
        wipeFrom: 'left',
      }
    case 'diagonal':
      return { presentation: wipe({ direction: 'from-top-left' }), wipeFrom: 'left' }
    case 'fade':
      return { presentation: fade(), wipeFrom: 'left' }
    case 'cube':
      return { presentation: cube({ direction: 'from-right' }), wipeFrom: 'left' }
  }
}
