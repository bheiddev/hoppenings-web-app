/**
 * Native 9:16 reel layouts. Same SlideSpec / Brand data as carousel JPEGs,
 * but a separate layout tree — do not import carousel WIDTH/HEIGHT or renderSlideElement.
 */
import { PROMO_DEMO_ASPECT } from '../../../supabase/functions/_shared/promoAssets'
import {
  REEL_SAFE_BOTTOM,
  REEL_SAFE_TOP,
  resolveAppPromoLayout,
  resolveTapTrackerLayout,
} from '../../../supabase/functions/_shared/promoLayout'
import {
  beatsToFrames,
  COVER_LIST_DELAY_FRAMES,
  COVER_LIST_FRAMES,
  COVER_LOADING_FRAMES,
} from '../anim/timing'
import { COVER_LIST, type CoverPreview, type SlideItem, type SlideSpec } from '../shared/slides'
import {
  BODY,
  DISPLAY,
  type Anim,
  type Brand,
  type El,
} from '../shared/templates'

export const REEL_LAYOUT_W = 1080
export const REEL_LAYOUT_H = 1920

/**
 * Match PostReelPanel Instagram safe-zone overlay + a solid top brand band:
 * top 10% bg · bottom 21.9% · right 13% (likes / caption / chrome).
 */
const SAFE_TOP = REEL_SAFE_TOP
const SAFE_BOTTOM = REEL_SAFE_BOTTOM
const SAFE_RIGHT = Math.round(REEL_LAYOUT_W * 0.13) // ~140
const PAD_LEFT = 72
const PAD_RIGHT = SAFE_RIGHT
/**
 * Extra top inset so cover / featured / end align with Paid Ad titles.
 * Ads center their block under SAFE_TOP (~80px of air); match that here.
 */
const CONTENT_DOWN = 80

function ts(size: number): number {
  return Math.round(size * 1.12)
}

// deno-lint-ignore no-explicit-any
type Child = El | string | null | false | undefined

// deno-lint-ignore no-explicit-any
function h(type: string, style: Record<string, any> | null, ...children: Child[]): El {
  const kids = children.filter((c) => c !== null && c !== false && c !== undefined) as (El | string)[]
  return {
    type,
    props: {
      style: { display: 'flex', ...(style ?? {}) },
      children: kids.length === 0 ? undefined : kids.length === 1 ? kids[0] : kids,
    },
  }
}

function anim<T extends El | null>(el: T, a: Anim): T {
  if (el) el.props.anim = a
  return el
}

function alpha(hex: string, a: number): string {
  const m = hex.replace('#', '')
  const n = parseInt(m.length === 3 ? m.split('').map((c) => c + c).join('') : m, 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`
}

function truncate(text: string, max: number): string {
  const t = text.trim().replace(/\s+/g, ' ')
  if (t.length <= max) return t.replace(/[\s,;:.–-]+$/, '')
  const cut = t.slice(0, max - 1)
  const sp = cut.lastIndexOf(' ')
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,;:.–-]+$/g, '') + '…'
}

function cleanText(t: string): string {
  return t.trim().replace(/\s+/g, ' ')
}

function estLines(text: string, fontSize: number, emPerChar: number, width: number): number {
  return Math.max(1, Math.ceil((text.length * fontSize * emPerChar) / width))
}

function goldRule(b: Brand, width = 100): El {
  return h('div', { width, height: 5, backgroundColor: b.colors.accent, flexShrink: 0 })
}

function priceBlock(b: Brand, price: string, size = 34): El {
  return h('div', {
    display: 'flex', alignItems: 'center',
    fontFamily: DISPLAY, fontSize: size, lineHeight: 1.2, letterSpacing: '0.04em', textTransform: 'uppercase',
    color: b.colors.primary_dark, backgroundColor: b.colors.accent, padding: '16px 20px', flexShrink: 0,
  }, price)
}

const CONTENT_W = REEL_LAYOUT_W - PAD_LEFT - PAD_RIGHT
const DISPLAY_EM = 0.52
/** Display titles need ≥1.05 so glyphs don't paint into the next line's box. */
const DISPLAY_LH = 1.06

function wrapCount(text: string, size: number, width: number): { lines: number; longestWord: number } {
  const perLine = Math.max(1, Math.floor(width / (size * DISPLAY_EM)))
  let lines = 1, used = 0, longestWord = 0
  for (const word of text.trim().split(/\s+/)) {
    longestWord = Math.max(longestWord, word.length)
    const need = used === 0 ? word.length : used + 1 + word.length
    if (need <= perLine) used = need
    else { lines++; used = word.length }
  }
  return { lines, longestWord: longestWord / perLine }
}

function fitText(text: string, width: number, options: [number, number][]): { size: number; text: string; lines: number } {
  const t = text.trim().replace(/\s+/g, ' ')
  for (const [size, maxLines] of options) {
    const w = wrapCount(t, size, width)
    if (w.lines <= maxLines && w.longestWord <= 1) return { size, text: t, lines: w.lines }
  }
  const [size, maxLines] = options[options.length - 1]
  return { size, text: truncate(t, Math.floor(width / (size * DISPLAY_EM)) * maxLines), lines: maxLines }
}

// ---------------------------------------------------------------------------
// Cover
// ---------------------------------------------------------------------------

const COL_GAP = 36
const HERO_W = Math.floor((CONTENT_W - COL_GAP) / 2)
const LIST_W = HERO_W
/** Shorter hero so the cover row clears the bottom IG chrome. */
const HERO_PHOTO_H = 280
/** Loading CTA sits this far below the standard bottom safe line (still above IG caption chrome). */
const COVER_CTA_DROP = 60

function heroCard(b: Brand, pv: CoverPreview): El {
  const c = b.colors
  const inner = HERO_W - 48
  const fit = fitText(pv.title, inner, [[ts(48), 2], [ts(40), 2], [ts(34), 2]])
  const breweryChars = Math.floor(inner / (ts(22) * 0.52))
  const desc = (pv.description ?? '').trim()
  const descText = desc
    ? truncate(desc, Math.floor(inner / (ts(20) * 0.48)) * 2)
    : null
  return h('div', {
    width: HERO_W, flexDirection: 'column', flexShrink: 0, backgroundColor: c.tan, borderRadius: 20, overflow: 'hidden',
  },
    pv.imageData
      ? {
        type: 'img',
        props: {
          src: pv.imageData, width: HERO_W, height: HERO_PHOTO_H,
          style: { width: HERO_W, height: HERO_PHOTO_H, objectFit: 'cover', borderTopLeftRadius: 20, borderTopRightRadius: 20 },
        },
      }
      : h('div', {
        width: HERO_W, height: HERO_PHOTO_H, alignItems: 'center', justifyContent: 'center', padding: 28,
        backgroundColor: c.primary, fontFamily: DISPLAY, fontSize: 68, lineHeight: 1, textTransform: 'uppercase',
        color: c.accent, textAlign: 'center',
      }, pv.type === 'release' ? 'New beer' : pv.time),
    h('div', { flexDirection: 'column', padding: '20px 24px 24px 24px' },
      h('div', {
        fontWeight: 700, fontSize: ts(20), letterSpacing: '0.14em', textTransform: 'uppercase', color: c.primary,
      }, pv.type === 'release' ? 'New beer release' : pv.label),
      h('div', {
        marginTop: 20, fontFamily: DISPLAY, fontSize: fit.size, lineHeight: 1.05, letterSpacing: '0.01em',
        textTransform: 'uppercase', color: c.primary_dark,
      }, fit.text),
      h('div', {
        marginTop: 10, fontWeight: 700, fontSize: ts(22), color: c.primary,
        whiteSpace: 'nowrap', overflow: 'hidden',
      }, truncate(pv.brewery, breweryChars)),
      descText
        ? h('div', {
          marginTop: 10, fontWeight: 500, fontSize: ts(20), lineHeight: 1.3, color: alpha(c.primary_dark, 0.72),
        }, descText)
        : null,
    ),
  )
}

function alsoToday(b: Brand, list: CoverPreview[]): El {
  const c = b.colors
  const rows = list.slice(0, COVER_LIST)
  const titleW = LIST_W - 8
  const n = Math.max(1, rows.length)
  // Hold 0.5s, then stagger rises across the next 1s.
  const delay = COVER_LIST_DELAY_FRAMES
  const rowDur = Math.max(8, Math.round(COVER_LIST_FRAMES * 0.45))
  const gap = Math.max(1, Math.round((COVER_LIST_FRAMES - rowDur) / Math.max(1, n - 1)))
  return h('div', { width: LIST_W, flexDirection: 'column', flexShrink: 0 },
    anim(h('div', {
      flexShrink: 0, fontWeight: 700, fontSize: ts(26), letterSpacing: '0.18em',
      textTransform: 'uppercase', color: c.accent, width: LIST_W,
    }, 'Also today'), {
      kind: 'fade', order: 0, at: delay, duration: Math.round(COVER_LIST_FRAMES * 0.35),
    }),
    h('div', { flexDirection: 'column', marginTop: 28, width: LIST_W },
      ...rows.map((pv, i) => {
        const fit = fitText(pv.title, titleW, [[ts(32), 1], [ts(28), 2], [ts(24), 2]])
        const top = pv.type === 'release' ? 'New beer' : `${pv.label} · ${pv.time}`
        const last = i === rows.length - 1
        return anim(h('div', {
          flexDirection: 'column', flexShrink: 0, width: LIST_W,
          paddingTop: 12, paddingBottom: 12,
          borderBottom: last ? 'none' : `1px solid ${alpha(c.cream, 0.16)}`,
        },
          h('div', {
            fontWeight: 700, fontSize: ts(16), letterSpacing: '0.1em', textTransform: 'uppercase',
            color: c.accent, width: LIST_W, lineHeight: 1.2,
          }, truncate(top, Math.floor(titleW / (ts(16) * DISPLAY_EM)))),
          h('div', {
            marginTop: 8, fontFamily: DISPLAY, fontSize: fit.size, lineHeight: DISPLAY_LH, letterSpacing: '0.01em',
            textTransform: 'uppercase', color: '#FFFFFF', width: titleW,
          }, fit.text),
          h('div', {
            marginTop: 8, fontWeight: 600, fontSize: ts(20), lineHeight: 1.25, color: alpha(c.cream, 0.72), width: LIST_W,
          }, truncate(pv.brewery, Math.floor(titleW / (ts(20) * 0.48)))),
        ), { kind: 'rise', order: 0, at: delay + i * gap, duration: rowDur })
      }),
    ),
  )
}

function cover(b: Brand, s: Extract<SlideSpec, { kind: 'cover' }>): El {
  const [hero, ...list] = s.previews ?? []
  const big = !hero
  const c = b.colors
  const ctaH = 92
  const topPad = SAFE_TOP + CONTENT_DOWN
  const ctaBottom = SAFE_BOTTOM - COVER_CTA_DROP
  const bottomReserve = ctaBottom + ctaH + 24
  const headlineSize = big ? ts(148) : ts(104)

  // Static open (date/title/hero); Also-today after 0.5s; loading CTA by 0.25s; wipe at 2.75s.
  return h('div', {
    width: REEL_LAYOUT_W, height: REEL_LAYOUT_H, flexDirection: 'column',
    backgroundColor: c.primary_dark, color: '#FFFFFF', fontFamily: BODY,
    padding: `${topPad}px ${PAD_RIGHT}px ${bottomReserve}px ${PAD_LEFT}px`,
    position: 'relative',
  },
    h('div', {
      flexShrink: 0, fontFamily: BODY, fontWeight: 700, fontSize: ts(40), letterSpacing: '0.2em',
      textTransform: 'uppercase', color: c.accent, lineHeight: 1.2,
    }, s.dateEyebrow),
    h('div', {
      flexDirection: 'column', justifyContent: 'flex-start', flexShrink: 0,
      marginTop: 24,
    },
      goldRule(b, 140),
      h('div', {
        flexDirection: 'column', marginTop: 20, fontFamily: DISPLAY,
        fontSize: headlineSize,
        lineHeight: DISPLAY_LH, letterSpacing: '0.02em', textTransform: 'uppercase', color: '#FFFFFF',
      },
        h('div', null, "What's"),
        h('div', { marginTop: 10 }, 'Hoppening?'),
      ),
      h('div', {
        marginTop: 18, fontFamily: DISPLAY, fontSize: big ? ts(64) : ts(48),
        lineHeight: DISPLAY_LH, letterSpacing: '0.04em', textTransform: 'uppercase', color: c.accent,
      }, `In ${s.city}`),
    ),
    hero
      ? h('div', {
        flexGrow: 1, flexShrink: 1, minHeight: 0, width: CONTENT_W, marginTop: 36,
        justifyContent: 'flex-start', alignItems: 'flex-start',
      },
        h('div', {
          justifyContent: 'space-between', alignItems: 'flex-start', width: CONTENT_W,
        },
          heroCard(b, hero),
          list.length ? alsoToday(b, list) : null,
        ))
      : null,
    h('div', {
      position: 'absolute', left: PAD_LEFT, right: PAD_RIGHT, bottom: ctaBottom,
      alignItems: 'center', justifyContent: 'center', height: ctaH,
    },
      anim(h('div', {
        fontFamily: DISPLAY, fontSize: ts(34), letterSpacing: '0.14em', textTransform: 'uppercase',
        color: c.primary_dark, backgroundColor: c.accent, padding: '24px 40px',
      }, "Today's lineup loading…"), {
        kind: 'pulse', order: 0, at: 0, duration: COVER_LOADING_FRAMES,
      }),
    ),
  )
}

// ---------------------------------------------------------------------------
// Featured
// ---------------------------------------------------------------------------

/** Photo band under the top bg — leave room for copy above the bottom chrome. */
const PHOTO_H = 600
/** Featured copy sits a bit inset from the left safe pad. */
const FEATURED_PAD_LEFT = PAD_LEFT + 28
/** Extra space under the brewery photo before time/title/etc. */
const FEATURED_PHOTO_CONTENT_DOWN = 16
/** Cap reel event/release descriptions to about this many lines. */
const FEATURED_DESC_LINES = 5

function brewerySize(name: string): number {
  const n = name.trim().length
  if (n > 36) return ts(34)
  if (n > 28) return ts(38)
  if (n > 22) return ts(42)
  return ts(46)
}

function featuredBrewery(b: Brand, name: string): El {
  const fontSize = brewerySize(name)
  const lineH = 1.3
  const nameW = REEL_LAYOUT_W - FEATURED_PAD_LEFT - PAD_RIGHT - 64
  const lines = Math.min(2, Math.max(1, estLines(name, fontSize, 0.55, nameW)))
  return h('div', {
    alignItems: 'flex-start', flexShrink: 0, width: '100%', fontWeight: 700, fontSize,
    letterSpacing: '0.06em', textTransform: 'uppercase', color: alpha(b.colors.cream, 0.78),
  },
    h('div', {
      width: 44, height: 5, flexShrink: 0, backgroundColor: b.colors.accent,
      marginRight: 22, marginTop: Math.round(fontSize * 0.55),
    }),
    h('div', {
      flexShrink: 1, minWidth: 0, flexGrow: 1, width: nameW, lineHeight: lineH,
      maxHeight: Math.ceil(fontSize * lineH * lines) + 2, overflow: 'hidden',
    }, name),
  )
}

function featuredWithPhoto(b: Brand, s: Extract<SlideSpec, { kind: 'featured' }>, src: string): El {
  const c = b.colors
  const it = s.item
  const title = truncate(it.title, 60)
  const titleSize = ts(title.length <= 16 ? 96 : title.length <= 28 ? 86 : 76)
  const timeSize = ts(64)
  const top = 40 + FEATURED_PHOTO_CONTENT_DOWN
  const bottom = SAFE_BOTTOM
  const descSize = ts(32)
  const descLineH = descSize * 1.4
  const descWidth = REEL_LAYOUT_W - FEATURED_PAD_LEFT - PAD_RIGHT
  const charsPerLine = Math.max(20, Math.floor(descWidth / (descSize * 0.52)))
  const descFull = it.description ? cleanText(it.description) : ''
  const desc = descFull
    ? truncate(descFull, FEATURED_DESC_LINES * charsPerLine - 4)
    : ''

  return h('div', {
    width: REEL_LAYOUT_W, height: REEL_LAYOUT_H, flexDirection: 'column',
    backgroundColor: c.primary_dark, color: '#FFFFFF', fontFamily: BODY,
    paddingTop: SAFE_TOP + CONTENT_DOWN,
  },
    h('div', { width: REEL_LAYOUT_W, height: PHOTO_H, minHeight: PHOTO_H, flexShrink: 0 },
      anim({
        type: 'img',
        props: {
          src, width: REEL_LAYOUT_W, height: PHOTO_H,
          style: { width: REEL_LAYOUT_W, height: PHOTO_H, objectFit: 'cover', objectPosition: 'center center' },
        },
      }, { kind: 'focus', order: 0 }),
    ),
    h('div', {
      flexDirection: 'column', justifyContent: 'flex-start', flexGrow: 1, flexShrink: 1,
      minHeight: 0, overflow: 'hidden',
      padding: `${top}px ${PAD_RIGHT}px ${bottom}px ${FEATURED_PAD_LEFT}px`,
    },
      h('div', { alignItems: 'center', flexShrink: 0, width: '100%' },
        anim(h('div', {
          flexShrink: 0, fontFamily: DISPLAY, fontSize: timeSize, lineHeight: DISPLAY_LH,
          letterSpacing: '0.04em', textTransform: 'uppercase', color: c.accent,
        }, it.time), { kind: 'slide', order: 1, dir: 'left' }),
        it.price
          ? anim(h('div', { marginLeft: 28, flexShrink: 0 }, priceBlock(b, it.price, ts(40))), { kind: 'pop', order: 2 })
          : null,
      ),
      anim(h('div', {
        flexShrink: 0, marginTop: 28, fontFamily: DISPLAY, fontSize: titleSize, lineHeight: DISPLAY_LH,
        letterSpacing: '0.02em', textTransform: 'uppercase', color: '#FFFFFF',
        maxHeight: titleSize * DISPLAY_LH * 3 + 8, overflow: 'hidden', width: '100%',
      }, title), { kind: 'words', order: 2 }),
      anim(h('div', { flexShrink: 0, marginTop: 28, width: '100%' }, featuredBrewery(b, it.brewery)), { kind: 'rise', order: 3 }),
      it.meta
        ? anim(h('div', {
          flexShrink: 0, marginTop: 18, fontWeight: 600, fontSize: ts(32), lineHeight: 1.25,
          letterSpacing: '0.06em', textTransform: 'uppercase', color: c.accent,
        }, it.meta), { kind: 'fade', order: 3, offset: beatsToFrames(0.5) })
        : null,
      desc
        ? anim(h('div', {
          flexShrink: 0, marginTop: 22, fontSize: descSize, lineHeight: 1.4, color: '#FFFFFF',
          maxHeight: FEATURED_DESC_LINES * descLineH + 2, overflow: 'hidden', width: '100%',
        }, desc), { kind: 'fade', order: 4 })
        : null,
    ),
  )
}

function featuredPlain(b: Brand, s: Extract<SlideSpec, { kind: 'featured' }>): El {
  const it = s.item
  const c = b.colors
  const titleSize = ts(104)
  const descSize = ts(34)
  const descLineH = descSize * 1.4
  const descWidth = REEL_LAYOUT_W - FEATURED_PAD_LEFT - PAD_RIGHT
  const charsPerLine = Math.max(20, Math.floor(descWidth / (descSize * 0.52)))
  const descFull = it.description ? cleanText(it.description) : ''
  const desc = descFull
    ? truncate(descFull, FEATURED_DESC_LINES * charsPerLine - 4)
    : ''
  return h('div', {
    width: REEL_LAYOUT_W, height: REEL_LAYOUT_H, flexDirection: 'column',
    padding: `${SAFE_TOP + CONTENT_DOWN}px ${PAD_RIGHT}px ${SAFE_BOTTOM}px ${FEATURED_PAD_LEFT}px`,
    backgroundColor: c.primary, color: '#FFFFFF', fontFamily: BODY,
  },
    anim(h('div', {
      fontWeight: 600, fontSize: ts(28), letterSpacing: '0.14em', lineHeight: 1.25,
      color: alpha(c.cream, 0.78),
    }, s.dateEyebrow), { kind: 'fade', order: 0 }),
    h('div', { flexDirection: 'column', justifyContent: 'flex-start', flexGrow: 1, marginTop: 40 },
      h('div', { alignItems: 'center' },
        anim(h('div', {
          fontFamily: DISPLAY, fontSize: ts(76), lineHeight: DISPLAY_LH, letterSpacing: '0.04em',
          textTransform: 'uppercase', color: c.accent,
        }, it.time), { kind: 'slide', order: 1, dir: 'left' }),
        it.price ? anim(h('div', { marginLeft: 28 }, priceBlock(b, it.price, ts(42))), { kind: 'pop', order: 2 }) : null,
      ),
      anim(h('div', {
        marginTop: 28, fontFamily: DISPLAY, fontSize: titleSize, lineHeight: DISPLAY_LH, letterSpacing: '0.02em',
        textTransform: 'uppercase', color: '#FFFFFF', maxHeight: titleSize * DISPLAY_LH * 3 + 8, overflow: 'hidden',
      }, truncate(it.title, 42)), { kind: 'words', order: 2 }),
      anim(h('div', { marginTop: 32 }, featuredBrewery(b, it.brewery)), { kind: 'rise', order: 3 }),
      desc
        ? anim(h('div', {
          marginTop: 28, fontSize: descSize, lineHeight: 1.4, color: '#FFFFFF',
          maxHeight: FEATURED_DESC_LINES * descLineH + 2, overflow: 'hidden',
        }, desc), { kind: 'fade', order: 4 })
        : null,
    ),
  )
}

function featured(b: Brand, s: Extract<SlideSpec, { kind: 'featured' }>): El {
  return s.item.imageData ? featuredWithPhoto(b, s, s.item.imageData) : featuredPlain(b, s)
}

// ---------------------------------------------------------------------------
// List / end (legacy kinds — still supported so older specs render)
// ---------------------------------------------------------------------------

function lineupRow(b: Brand, it: SlideItem, timeW: number, isLast: boolean): El {
  const left = it.type === 'release' ? 'New' : it.time
  const sub = it.type === 'release' && it.meta ? `${it.brewery} · ${it.meta}` : it.brewery
  return h('div', {
    alignItems: 'flex-start', flexShrink: 0, padding: '28px 0',
    borderBottom: isLast ? 'none' : '2px solid rgba(255,255,255,0.10)',
  },
    h('div', {
      width: timeW, flexShrink: 0, paddingTop: 6, paddingRight: 20, fontWeight: 700, fontSize: ts(28),
      letterSpacing: '0.06em', textTransform: 'uppercase', color: b.colors.accent,
    }, left),
    h('div', { flexDirection: 'column', flexGrow: 1, flexShrink: 1, minWidth: 0 },
      h('div', {
        fontFamily: DISPLAY, fontSize: ts(52), lineHeight: DISPLAY_LH, letterSpacing: '0.02em',
        textTransform: 'uppercase', color: '#FFFFFF', maxHeight: ts(52) * DISPLAY_LH * 2 + 4, overflow: 'hidden',
      }, truncate(it.title, 50)),
      h('div', { marginTop: 12, fontSize: ts(30), lineHeight: 1.3, color: alpha(b.colors.cream, 0.65) }, sub),
    ),
    it.price ? h('div', { marginLeft: 20 }, priceBlock(b, it.price)) : null,
  )
}

function list(b: Brand, s: Extract<SlideSpec, { kind: 'list' }>): El {
  const longest = Math.max(...s.items.map((i) => (i.type === 'release' ? 'New' : i.time).length), 4)
  const timeW = Math.min(250, Math.max(130, Math.round(longest * 19 + 28)))
  const c = b.colors
  return h('div', {
    width: REEL_LAYOUT_W, height: REEL_LAYOUT_H, flexDirection: 'column',
    padding: `${SAFE_TOP + CONTENT_DOWN}px ${PAD_RIGHT}px ${SAFE_BOTTOM}px ${PAD_LEFT}px`,
    backgroundColor: c.primary_dark, color: '#FFFFFF', fontFamily: BODY,
  },
    h('div', {
      flexShrink: 0, fontWeight: 700, fontSize: ts(28), letterSpacing: '0.18em',
      textTransform: 'uppercase', color: c.accent, lineHeight: 1.25,
    }, s.dateEyebrow),
    h('div', {
      flexShrink: 0, marginTop: 28, fontFamily: DISPLAY, fontSize: ts(104), lineHeight: DISPLAY_LH,
      letterSpacing: '0.03em', textTransform: 'uppercase', color: '#FFFFFF',
    }, s.heading),
    h('div', { flexShrink: 0, marginTop: 24 }, goldRule(b)),
    h('div', { flexDirection: 'column', flexShrink: 1, minHeight: 0, overflow: 'hidden', marginTop: 16 },
      ...s.items.map((it, i) => lineupRow(b, it, timeW, i === s.items.length - 1)),
    ),
  )
}

function end(b: Brand, s: Extract<SlideSpec, { kind: 'end' }>): El {
  const c = b.colors
  const phoneSrc = b.appImageData
  const phoneW = 380
  const phoneH = Math.round(phoneW * (1100 / 634))
  return h('div', {
    width: REEL_LAYOUT_W, height: REEL_LAYOUT_H, flexDirection: 'column', alignItems: 'center',
    padding: `${SAFE_TOP + CONTENT_DOWN}px ${PAD_RIGHT}px ${SAFE_BOTTOM}px ${PAD_LEFT}px`,
    backgroundColor: c.primary, color: '#FFFFFF', fontFamily: BODY,
  },
    anim(h('div', {
      fontFamily: DISPLAY, fontSize: ts(120), lineHeight: DISPLAY_LH, letterSpacing: '0.05em',
      textTransform: 'uppercase', color: c.accent,
    }, b.name), { kind: 'words', order: 0 }),
    anim(h('div', {
      marginTop: 28, fontWeight: 700, fontSize: ts(36), lineHeight: 1.3, letterSpacing: '0.04em', textAlign: 'center',
    }, `The brewery scene in ${s.city}`), { kind: 'fade', order: 1 }),
    phoneSrc
      ? anim({
        type: 'img',
        props: {
          src: phoneSrc, width: phoneW, height: phoneH,
          style: { width: phoneW, height: phoneH, objectFit: 'contain', marginTop: 48, flexShrink: 0 },
        },
      }, { kind: 'rise', order: 2 })
      : null,
    h('div', { flexGrow: 1 }),
    anim(h('div', {
      fontFamily: DISPLAY, fontSize: ts(40), letterSpacing: '0.14em', textTransform: 'uppercase',
      color: c.primary_dark, backgroundColor: c.accent, padding: '28px 40px',
    }, s.cta), { kind: 'pop', order: 6 }),
  )
}

// ---------------------------------------------------------------------------
// Promo (Paid Ad / animated) — full 9:16, roomier than 4:5 carousel promos
// ---------------------------------------------------------------------------

/** Shared Paid Ad CTA — solid bar, subline centered above. */
const PROMO_CTA_H = 96
const PROMO_CTA_FONT = 32
const PROMO_SUB_GAP = 40
const PROMO_SUB_SIZE = 22
const PROMO_CTA_RESERVE = PROMO_CTA_H + PROMO_SUB_GAP + Math.round(PROMO_SUB_SIZE * 1.12) + 28
/** Fixed gap between numbered list rows — sized to track phone demo height. */
const PROMO_LIST_GAP = 68
/** Phone inset from the right — larger = further left (text still uses PAD_RIGHT for the IG rail). */
const PROMO_PHONE_RIGHT = 168
const PROMO_PHONE_PULL = Math.max(0, PAD_RIGHT - PROMO_PHONE_RIGHT)

const LOGO_CYCLE_SIZE = 112
const LOGO_HEADER_SIZE = Math.round(20 * 1.15) // ~23
/** Pull the CTA bar in from the left so it doesn’t span full content width. */
const PROMO_CTA_LEFT_INSET = 95
/** Extra chop on the right end of the CTA (px). */
const PROMO_CTA_RIGHT_INSET = 15
/** Drop the CTA block toward the bottom edge (px subtracted from bottom pad). */
const PROMO_CTA_DOWN = 28
/** Participating brewery logos (white-on-black). More can be appended as assets land. */
const PARTICIPATING_BREWERY_LOGOS = [
  '/assets/promos/brewery-logos/gunslinger.png',
  '/assets/promos/brewery-logos/urban-animal-star-ranch.png',
  '/assets/promos/brewery-logos/urban-animal-downtown.png',
  '/assets/promos/brewery-logos/occ-brewing.png',
  '/assets/promos/brewery-logos/armillary-brewing.png',
  '/assets/promos/brewery-logos/mash-mechanix.png',
  '/assets/promos/brewery-logos/wackadoo-brewing.png',
  '/assets/promos/brewery-logos/whistlepig-brewing.png',
] as const

/** Top-right participating brewery logos — right-aligned to the phone column, 1s cycle. */
function participatingBreweries(b: Brand, columnWidth: number): El {
  const c = b.colors
  const logos = PARTICIPATING_BREWERY_LOGOS.map((src) => ({
    type: 'img' as const,
    props: {
      src,
      width: LOGO_CYCLE_SIZE,
      height: LOGO_CYCLE_SIZE,
      style: {
        display: 'flex',
        width: LOGO_CYCLE_SIZE,
        height: LOGO_CYCLE_SIZE,
        objectFit: 'contain',
        flexShrink: 0,
        backgroundColor: 'transparent',
      },
    },
  }))

  return h('div', {
    flexDirection: 'column',
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
    flexShrink: 0,
    width: columnWidth,
    // Match the phone column’s right edge exactly.
    marginRight: -PROMO_PHONE_PULL,
  },
    anim(h('div', {
      flexDirection: 'column',
      alignItems: 'flex-end',
      marginBottom: 16,
      fontFamily: DISPLAY,
      fontSize: ts(LOGO_HEADER_SIZE),
      letterSpacing: '0.1em',
      textTransform: 'uppercase',
      lineHeight: 1.15,
      textAlign: 'right',
    },
      h('div', { color: c.accent }, 'Participating'),
      h('div', { color: '#FFFFFF' }, 'Breweries'),
    ), { kind: 'fade', order: 2 }),
    // Same fade beat as the header, then keep cycling logos inside.
    anim(
      h('div', {
        width: LOGO_CYCLE_SIZE,
        height: LOGO_CYCLE_SIZE,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      },
        anim(
          h('div', {
            width: LOGO_CYCLE_SIZE,
            height: LOGO_CYCLE_SIZE,
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }, ...logos),
          { kind: 'cycle', order: 2, intervalSec: 1 },
        ),
      ),
      { kind: 'fade', order: 2 },
    ),
  )
}

function promoCtaFooter(b: Brand, ctaText: string, bottomPad: number): El {
  const c = b.colors
  const ctaW = CONTENT_W - PROMO_CTA_LEFT_INSET - PROMO_CTA_RIGHT_INSET
  return h('div', {
    position: 'absolute',
    left: PAD_LEFT + PROMO_CTA_LEFT_INSET,
    right: PAD_RIGHT + PROMO_CTA_RIGHT_INSET,
    bottom: Math.max(16, bottomPad - PROMO_CTA_DOWN),
    flexDirection: 'column', alignItems: 'stretch', width: ctaW,
  },
    anim(h('div', {
      width: '100%', justifyContent: 'center', alignItems: 'center',
      marginBottom: PROMO_SUB_GAP,
      fontSize: ts(PROMO_SUB_SIZE), fontWeight: 600, letterSpacing: '0.14em',
      textTransform: 'uppercase', color: alpha(c.cream, 0.72), textAlign: 'center',
    }, 'Free on iPhone and Android'), { kind: 'fade', order: 7 }),
    anim(h('div', {
      alignItems: 'center', justifyContent: 'center', height: PROMO_CTA_H, width: '100%',
      fontFamily: DISPLAY, fontSize: ts(PROMO_CTA_FONT), letterSpacing: '0.12em',
      textTransform: 'uppercase', color: c.primary_dark, backgroundColor: c.accent,
    }, ctaText), { kind: 'pop', order: 8 }),
  )
}

function promoPhoneSize(phoneW: number, maxH: number, aspect = PROMO_DEMO_ASPECT): { w: number; h: number } {
  let w = Math.max(120, phoneW)
  let h = Math.round(w * aspect)
  if (h > maxH) {
    h = maxH
    w = Math.round(h / aspect)
  }
  return { w, h }
}

function promoPhoneDemo(
  src: string,
  poster: string | null | undefined,
  size: { w: number; h: number },
  a: Anim
): El {
  const { w, h } = size
  const radius = Math.round(w * 0.14)
  return anim({
    type: 'video',
    props: {
      src,
      poster: poster || undefined,
      width: w,
      height: h,
      style: {
        width: w, height: h, objectFit: 'cover', borderRadius: radius, flexShrink: 0,
        backgroundColor: '#0a0a0a',
        border: `${Math.max(2, Math.round(w * 0.018))}px solid rgba(255,255,255,0.18)`,
        boxShadow: '0 28px 56px rgba(0,0,0,0.5)',
      },
    },
  }, a)
}

function promoTapTracker(b: Brand, s: Extract<SlideSpec, { kind: 'promo' }>): El {
  const c = b.colors
  const L = resolveTapTrackerLayout()
  const topPad = SAFE_TOP
  const bottomPad = SAFE_BOTTOM
  const steps = [
    ['01', 'Start with $1 off', 'Redeem the $1-off perk at a participating brewery to start your Tap Tracker.'],
    ['02', 'Log your return visits', "Open Hoppenings each time you're back at the brewery."],
    ['03', 'Unlock a free beer', 'Every 4th visit get a free beer.'],
  ] as const
  const demoSrc = b.promoAssets?.demoTapTracker
  const demoPoster = b.promoAssets?.demoTapTrackerPoster
  const tile = Math.max(8, L.logoTile)
  const phoneMaxH = REEL_LAYOUT_H - topPad - bottomPad - PROMO_CTA_RESERVE - 120
  const phoneSize = demoSrc
    ? promoPhoneSize(L.demoPhoneW, phoneMaxH)
    : { w: 4 * tile + 3 * L.logoGap, h: tile * 4 + L.logoGap * 3 }
  const leftW = REEL_LAYOUT_W - PAD_LEFT - PROMO_PHONE_RIGHT - phoneSize.w - L.colGap
  const cta = s.cta || b.cta_text || 'Get the app · Link in bio'

  return h('div', {
    width: REEL_LAYOUT_W, height: REEL_LAYOUT_H, flexDirection: 'column',
    backgroundColor: c.primary_dark, color: '#FFFFFF', fontFamily: BODY,
    padding: `${topPad}px ${PAD_RIGHT}px ${bottomPad + PROMO_CTA_RESERVE}px ${PAD_LEFT}px`,
    position: 'relative', overflow: 'hidden',
  },
    h('div', {
      flexGrow: 1, flexShrink: 1, minHeight: 0, width: '100%', flexDirection: 'column',
      justifyContent: 'center',
    },
      h('div', {
        flexShrink: 0, width: '100%', alignItems: 'flex-start', justifyContent: 'space-between',
      },
        h('div', {
          flexShrink: 1, minWidth: 0, flexDirection: 'column', fontFamily: DISPLAY,
          fontSize: ts(L.titleSize), lineHeight: DISPLAY_LH, letterSpacing: '0.02em',
          textTransform: 'uppercase', marginRight: 24,
        },
          anim(h('div', { color: '#FFFFFF' }, 'Come back.'), { kind: 'words', order: 0 }),
          anim(h('div', { color: c.accent, marginTop: L.titleLineGap }, 'Earn free beer.'), {
            kind: 'words', order: 1,
          }),
        ),
        participatingBreweries(b, phoneSize.w),
      ),
      h('div', {
        flexShrink: 0, width: '100%', height: phoneSize.h, marginTop: L.stepsAfterTitle,
        alignItems: 'stretch', justifyContent: 'space-between',
      },
        h('div', {
          flexDirection: 'column', width: leftW, height: phoneSize.h, flexShrink: 0,
          marginRight: L.colGap, justifyContent: 'center',
        },
          ...steps.map(([n, title, body], i) => anim(h('div', {
            flexDirection: 'column', flexShrink: 0,
            paddingTop: i === 0 ? 0 : PROMO_LIST_GAP,
          },
            h('div', { alignItems: 'baseline' },
              h('div', {
                fontFamily: DISPLAY, fontSize: ts(L.stepNumSize), letterSpacing: '0.08em',
                color: c.accent, marginRight: 14,
              }, n),
              h('div', {
                fontFamily: DISPLAY, fontSize: ts(L.stepTitleSize), lineHeight: DISPLAY_LH,
                letterSpacing: '0.04em', textTransform: 'uppercase', color: '#FFFFFF',
              }, title),
            ),
            h('div', {
              marginTop: L.stepBodyGap, fontSize: ts(L.stepBodySize), lineHeight: 1.4,
              color: alpha(c.cream, 0.68),
            }, body),
          ), { kind: 'rise', order: 5, offset: beatsToFrames(i * 0.5) })),
        ),
        h('div', {
          width: phoneSize.w, height: phoneSize.h, flexShrink: 0, marginRight: -PROMO_PHONE_PULL,
          alignItems: 'center', justifyContent: 'center',
        },
          demoSrc
            ? promoPhoneDemo(demoSrc, demoPoster, phoneSize, {
              kind: 'slide', order: 4, dir: 'right',
            })
            : h('div', {
              width: phoneSize.w, height: phoneSize.h, flexShrink: 0,
              backgroundColor: alpha(c.cream, 0.1), borderRadius: 16,
            }),
        ),
      ),
    ),
    promoCtaFooter(b, cta, bottomPad),
  )
}

const APP_FEATURES = [
  ['01', 'Discover events', "See what's happening today and this weekend."],
  ['02', 'Find breweries', 'Every brewery near you, in one place.'],
  ['03', 'New beer releases', 'Get notified when new beers hit the taps.'],
  ['04', 'Community', 'Make new friends. Get outside.'],
] as const

function promoApp(b: Brand, s: Extract<SlideSpec, { kind: 'promo' }>): El {
  const c = b.colors
  const L = resolveAppPromoLayout()
  const topPad = SAFE_TOP
  const bottomPad = SAFE_BOTTOM
  const demoSrc = b.promoAssets?.demoApp
  const demoPoster = b.promoAssets?.demoAppPoster
  const phoneSrc = s.appImageData ?? b.appImageData
  const phoneMaxH = REEL_LAYOUT_H - topPad - bottomPad - PROMO_CTA_RESERVE - 120
  const phoneAspect = demoSrc ? PROMO_DEMO_ASPECT : 1100 / 634
  const phoneSize = promoPhoneSize(L.phoneW, phoneMaxH, phoneAspect)
  const leftW = REEL_LAYOUT_W - PAD_LEFT - PROMO_PHONE_RIGHT - phoneSize.w - L.colGap
  const cta = s.cta || b.cta_text || 'Get the app · Link in bio'

  const phoneEl = demoSrc
    ? promoPhoneDemo(demoSrc, demoPoster, phoneSize, { kind: 'slide', order: 4, dir: 'right' })
    : phoneSrc
      ? anim({
        type: 'img',
        props: {
          src: phoneSrc, width: phoneSize.w, height: phoneSize.h,
          style: {
            width: phoneSize.w, height: phoneSize.h, objectFit: 'contain', flexShrink: 0,
          },
        },
      }, { kind: 'slide', order: 4, dir: 'right' })
      : anim(h('div', {
        width: phoneSize.w, height: phoneSize.h, flexShrink: 0, borderRadius: 36,
        backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center',
        fontFamily: DISPLAY, fontSize: ts(42), color: c.accent, textTransform: 'uppercase',
      }, 'Hoppenings'), { kind: 'slide', order: 4, dir: 'right' })

  return h('div', {
    width: REEL_LAYOUT_W, height: REEL_LAYOUT_H, flexDirection: 'column',
    backgroundColor: c.primary_dark, color: '#FFFFFF', fontFamily: BODY,
    padding: `${topPad}px ${PAD_RIGHT}px ${bottomPad + PROMO_CTA_RESERVE}px ${PAD_LEFT}px`,
    position: 'relative', overflow: 'hidden',
  },
    h('div', {
      flexGrow: 1, flexShrink: 1, minHeight: 0, width: '100%', flexDirection: 'column',
      justifyContent: 'center',
    },
      h('div', {
        flexShrink: 0, flexDirection: 'column', fontFamily: DISPLAY,
        fontSize: ts(L.titleSize), lineHeight: DISPLAY_LH, letterSpacing: '0.02em',
        textTransform: 'uppercase',
      },
        anim(h('div', { color: '#FFFFFF' }, 'The brewery scene'), { kind: 'words', order: 0 }),
        anim(h('div', { color: c.accent, marginTop: L.titleLineGap }, 'In your pocket'), {
          kind: 'words', order: 1,
        }),
      ),
      h('div', {
        flexShrink: 0, width: '100%', height: phoneSize.h, marginTop: L.featuresAfterTitle,
        alignItems: 'stretch', justifyContent: 'space-between',
      },
        h('div', {
          flexDirection: 'column', width: leftW, height: phoneSize.h, flexShrink: 0,
          marginRight: L.colGap, justifyContent: 'center',
        },
          ...APP_FEATURES.map(([n, title, body], i) => anim(h('div', {
            flexDirection: 'column', flexShrink: 0,
            paddingTop: i === 0 ? 0 : PROMO_LIST_GAP,
          },
            h('div', { alignItems: 'baseline' },
              h('div', {
                fontFamily: DISPLAY, fontSize: ts(L.featureNumSize), letterSpacing: '0.08em',
                color: c.accent, marginRight: 14,
              }, n),
              h('div', {
                fontFamily: DISPLAY, fontSize: ts(L.featureTitleSize), lineHeight: DISPLAY_LH,
                letterSpacing: '0.04em', textTransform: 'uppercase', color: '#FFFFFF',
              }, title),
            ),
            h('div', {
              marginTop: L.featureBodyGap, fontSize: ts(L.featureBodySize), lineHeight: 1.4,
              color: alpha(c.cream, 0.68),
            }, body),
          ), { kind: 'rise', order: 4, offset: beatsToFrames(i * 0.5) })),
        ),
        h('div', {
          width: phoneSize.w, height: phoneSize.h, flexShrink: 0, marginRight: -PROMO_PHONE_PULL,
          alignItems: 'center', justifyContent: 'center',
        }, phoneEl),
      ),
    ),
    promoCtaFooter(b, cta, bottomPad),
  )
}

function promo(b: Brand, s: Extract<SlideSpec, { kind: 'promo' }>): El {
  return s.variant === 'tap_tracker' ? promoTapTracker(b, s) : promoApp(b, s)
}

/** Day-arc chapter title card — full 9:16, lands before the Next wipe. */
function chapter(b: Brand, s: Extract<SlideSpec, { kind: 'chapter' }>): El {
  const c = b.colors
  const titleSize = ts(s.title.length > 16 ? 104 : 128)
  return h('div', {
    width: REEL_LAYOUT_W, height: REEL_LAYOUT_H, flexDirection: 'column',
    justifyContent: 'center', alignItems: 'flex-start',
    backgroundColor: c.primary_dark, color: '#FFFFFF', fontFamily: BODY,
    padding: `${SAFE_TOP + CONTENT_DOWN}px ${PAD_RIGHT}px ${SAFE_BOTTOM}px ${PAD_LEFT}px`,
  },
    anim(h('div', {
      fontWeight: 700, fontSize: ts(28), letterSpacing: '0.18em', lineHeight: 1.25,
      textTransform: 'uppercase', color: alpha(c.cream, 0.72),
    }, s.dateEyebrow), { kind: 'slide', order: 0, dir: 'left' }),
    anim(goldRule(b, 160), { kind: 'wipe', order: 1 }),
    anim(h('div', {
      marginTop: 40, fontFamily: DISPLAY, fontSize: titleSize, lineHeight: DISPLAY_LH,
      letterSpacing: '0.02em', textTransform: 'uppercase', color: '#FFFFFF',
      width: CONTENT_W,
    }, s.title), { kind: 'words', order: 2 }),
    s.subtitle
      ? anim(h('div', {
        marginTop: 28, fontFamily: DISPLAY, fontSize: ts(48), lineHeight: DISPLAY_LH,
        letterSpacing: '0.06em', textTransform: 'uppercase', color: c.accent,
      }, s.subtitle), { kind: 'fade', order: 3 })
      : null,
  )
}

/** Build the Remotion element tree for a reel scene (full 9:16). */
export function renderReelElement(b: Brand, s: SlideSpec): El {
  switch (s.kind) {
    case 'cover':
      return cover(b, s)
    case 'chapter':
      return chapter(b, s)
    case 'featured':
      return featured(b, s)
    case 'list':
      return list(b, s)
    case 'end':
      return end(b, s)
    case 'promo':
      return promo(b, s)
    case 'static':
      return h('div', { width: REEL_LAYOUT_W, height: REEL_LAYOUT_H, backgroundColor: b.colors.primary_dark })
  }
}
