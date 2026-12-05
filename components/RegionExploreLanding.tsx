'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { Colors } from '@/lib/colors'
import { HoppeningsAppPromo } from '@/components/breweryDemo/HoppeningsAppPromo'
import { HoppeningsAppPromoModal } from '@/components/breweryDemo/HoppeningsAppPromoModal'
import {
  ExploreTeaserRow,
  type ExploreTeaserBreweryStatus,
  type ExploreTeaserItem,
} from '@/components/ExploreTeaserRow'

/** Wait for the left nav list to settle, then flip the content card. */
const FLIP_OPEN_DELAY_MS = 1200
/** Pause on each flipped face before advancing to the next piece. */
const FLIP_FACE_HOLD_MS = 3200

export type { ExploreTeaserBreweryStatus, ExploreTeaserItem }

export type ExploreDayPage = {
  dateLabel: string
  items: ExploreTeaserItem[]
  emptyMessage: string
}

/** Stacked day groups (activity filters: trivia, run clubs, etc.). */
export type ExploreDayGroup = {
  weekdayLabel: string
  dateLabel: string
  items: ExploreTeaserItem[]
}

export type ExploreSection = {
  id: string
  label: string
  href: string
  panelLabel: string
  emptyMessage: string
  items: ExploreTeaserItem[]
  /** When set, enable chevron paging (event days or brewery pages). */
  dayPages?: ExploreDayPage[]
  /** When set, show all days in one list with prominent weekday headers. */
  dayGroups?: ExploreDayGroup[]
}

type RegionExploreLandingProps = {
  cityName: string
  subtitle: string
  sections: ExploreSection[]
  children?: ReactNode
}

function ChevronButton({
  direction,
  onClick,
  disabled,
  label,
}: {
  direction: 'prev' | 'next'
  onClick: () => void
  disabled: boolean
  label: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="inline-flex h-9 w-9 shrink-0 items-center justify-center transition-opacity hover:opacity-80 disabled:opacity-30"
      style={{ color: Colors.accent }}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
        {direction === 'prev' ? (
          <path
            d="M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z"
            fill="currentColor"
          />
        ) : (
          <path
            d="M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6-1.41-1.41z"
            fill="currentColor"
          />
        )}
      </svg>
    </button>
  )
}

export function RegionExploreLanding({
  cityName,
  subtitle,
  sections,
  children,
}: RegionExploreLandingProps) {
  const [activeId, setActiveId] = useState(sections[0]?.id ?? '')
  const [dayIndex, setDayIndex] = useState(0)
  const [flipPhase, setFlipPhase] = useState<'idle' | 'out' | 'in'>('idle')
  const [autoplayOn, setAutoplayOn] = useState(true)
  const userTouchedRef = useRef(false)
  const active = sections.find((section) => section.id === activeId) ?? sections[0]
  const dayPages = active?.dayPages
  const dayGroups = active?.dayGroups
  const hasDayPages = Boolean(dayPages && dayPages.length > 0)
  const hasDayGroups = Boolean(dayGroups && dayGroups.length > 0)
  const currentDay = hasDayPages ? dayPages![Math.min(dayIndex, dayPages!.length - 1)] : null
  const pageNavPrevLabel = 'Previous day'
  const pageNavNextLabel = 'Next day'

  /** Primary nav faces: first three sections (the three-line list). Autoplay flips to 2nd & 3rd. */
  const primarySections = sections.slice(0, 3)

  useEffect(() => {
    setDayIndex(0)
  }, [activeId])

  function selectSection(id: string, fromUser = false) {
    if (fromUser) {
      userTouchedRef.current = true
      setAutoplayOn(false)
    }
    if (id === activeId) return
    setFlipPhase('out')
    window.setTimeout(() => {
      setActiveId(id)
      setFlipPhase('in')
      window.setTimeout(() => setFlipPhase('idle'), 520)
    }, 280)
  }

  // After the three-line list sits for ~1s, flip the content card through the 2nd and 3rd pieces.
  useEffect(() => {
    if (!autoplayOn || primarySections.length < 2) return
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return
    }

    const timers: number[] = []
    const targets = primarySections.slice(1) // 2nd and 3rd — not the initial list selection

    timers.push(
      window.setTimeout(() => {
        if (userTouchedRef.current) return
        let step = 0
        const advance = () => {
          if (userTouchedRef.current || step >= targets.length) {
            setAutoplayOn(false)
            return
          }
          selectSection(targets[step].id)
          step += 1
          if (step < targets.length) {
            timers.push(window.setTimeout(advance, FLIP_FACE_HOLD_MS))
          } else {
            timers.push(window.setTimeout(() => setAutoplayOn(false), FLIP_FACE_HOLD_MS))
          }
        }
        advance()
      }, FLIP_OPEN_DELAY_MS)
    )

    return () => {
      for (const id of timers) window.clearTimeout(id)
    }
    // Only kick off once per mount for this region page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const panelLabel = currentDay?.dateLabel ?? active?.panelLabel ?? ''
  const emptyMessage = currentDay?.emptyMessage ?? active?.emptyMessage ?? ''
  const teasers = currentDay?.items ?? (hasDayGroups ? [] : active?.items ?? [])
  const flipClass =
    flipPhase === 'out'
      ? 'hop-explore-flip-out'
      : flipPhase === 'in'
        ? 'hop-explore-flip-in'
        : ''

  return (
    <div
      className="relative min-h-screen overflow-x-hidden"
      style={{ backgroundColor: Colors.primaryDark }}
    >
      {children}

      <div className="pointer-events-none absolute inset-0" aria-hidden>
        <div
          className="absolute inset-0"
          style={{
            background: `
              radial-gradient(ellipse 90% 70% at 15% 20%, rgba(248, 199, 1, 0.14) 0%, transparent 55%),
              radial-gradient(ellipse 70% 60% at 90% 75%, rgba(93, 37, 37, 0.85) 0%, transparent 50%),
              linear-gradient(165deg, ${Colors.primaryDark} 0%, ${Colors.primary} 42%, ${Colors.surfaceDark} 100%)
            `,
          }}
        />
        <div className="hop-posh-noise" />
        <div
          className="absolute -left-1/4 top-1/3 h-[50vh] w-[70vw] rounded-full opacity-30 blur-3xl"
          style={{ background: `radial-gradient(circle, ${Colors.accent}33 0%, transparent 70%)` }}
        />
      </div>

      <div className="relative z-[1] mx-auto grid min-h-[calc(100dvh-4rem)] max-w-7xl lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
        <div className="flex flex-col justify-center px-6 py-12 sm:px-10 lg:px-12 lg:py-16">
          <h1
            className="hop-home-fade hop-home-delay-1 mb-5 font-bold uppercase leading-[0.9] tracking-wide text-[clamp(2.5rem,10vw,6.5rem)]"
            style={{ color: Colors.textOnDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            {cityName}
          </h1>

          <p
            className="hop-home-fade hop-home-delay-2 mb-10 max-w-md text-base leading-relaxed sm:mb-12 sm:text-lg"
            style={{ color: 'rgba(249, 247, 242, 0.78)', fontFamily: 'var(--font-be-vietnam-pro)' }}
          >
            {subtitle}
          </p>

          <nav
            className="hop-home-fade hop-home-delay-3 flex flex-col items-start gap-1 sm:gap-2"
            aria-label={`Explore ${cityName}`}
          >
            {sections.map((section, index) => {
              const isActive = section.id === active?.id
              return (
                <button
                  key={section.id}
                  type="button"
                  onClick={() => selectSection(section.id, true)}
                  className="hop-home-region relative inline-flex items-baseline gap-4 py-2 text-left"
                  style={{
                    animationDelay: `${0.35 + index * 0.08}s`,
                    opacity: isActive ? 1 : 0.72,
                  }}
                  aria-pressed={isActive}
                >
                  <span
                    className="text-[10px] font-medium tabular-nums tracking-[0.2em] sm:text-xs"
                    style={{ color: Colors.accent, fontFamily: 'var(--font-be-vietnam-pro)' }}
                  >
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <span
                    className="text-2xl font-bold uppercase tracking-wide transition-colors duration-200 sm:text-4xl lg:text-5xl"
                    style={{
                      fontFamily: 'var(--font-fjalla-one)',
                      color: isActive ? Colors.accent : Colors.textOnDark,
                    }}
                  >
                    {section.label}
                  </span>
                </button>
              )
            })}
          </nav>
        </div>

        <div className="flex min-h-0 flex-col justify-start px-6 pb-14 pt-8 sm:px-10 lg:max-h-[calc(100dvh-4rem)] lg:overflow-y-auto lg:px-8 lg:pb-16 lg:pt-16">
          {active ? (
            <div className="hop-explore-flip-scene" style={{ perspective: '1400px' }}>
              <div
                key={`${active.id}-${currentDay?.dateLabel ?? 'static'}`}
                className={`hop-explore-flip-card ${flipClass || 'hop-explore-panel'}`}
                style={{
                  transformStyle: 'preserve-3d',
                  transformOrigin: 'center left',
                }}
              >
                <div className="mb-6 flex items-end justify-between gap-4">
                  <div className="min-w-0">
                    <p
                      className="mb-1 text-[11px] font-semibold uppercase tracking-[0.28em] sm:text-xs"
                      style={{ color: Colors.accent, fontFamily: 'var(--font-be-vietnam-pro)' }}
                    >
                      {active.label}
                    </p>
                    <div className="flex items-center gap-1 sm:gap-2">
                      {hasDayPages ? (
                        <ChevronButton
                          direction="prev"
                          label={pageNavPrevLabel}
                          disabled={dayIndex <= 0}
                          onClick={() => {
                            userTouchedRef.current = true
                            setAutoplayOn(false)
                            setDayIndex((i) => Math.max(0, i - 1))
                          }}
                        />
                      ) : null}
                      <h2
                        className="min-w-0 text-xl font-bold uppercase tracking-wide sm:text-2xl"
                        style={{ color: Colors.textOnDark, fontFamily: 'var(--font-fjalla-one)' }}
                      >
                        {panelLabel}
                      </h2>
                      {hasDayPages ? (
                        <ChevronButton
                          direction="next"
                          label={pageNavNextLabel}
                          disabled={dayIndex >= (dayPages?.length ?? 1) - 1}
                          onClick={() => {
                            userTouchedRef.current = true
                            setAutoplayOn(false)
                            setDayIndex((i) => Math.min((dayPages?.length ?? 1) - 1, i + 1))
                          }}
                        />
                      ) : null}
                    </div>
                  </div>
                  <Link
                    href={active.href}
                    className="shrink-0 text-sm font-semibold uppercase tracking-[0.12em] transition-opacity hover:opacity-80"
                    style={{ color: Colors.accent, fontFamily: 'var(--font-fjalla-one)' }}
                  >
                    Full page
                  </Link>
                </div>

                {hasDayGroups ? (
                  dayGroups!.length === 0 ? (
                    <p
                      className="text-base leading-relaxed"
                      style={{
                        color: 'rgba(249, 247, 242, 0.65)',
                        fontFamily: 'var(--font-be-vietnam-pro)',
                      }}
                    >
                      {emptyMessage}
                    </p>
                  ) : (
                    <div className="flex flex-col gap-8">
                      {dayGroups!.map((group) => (
                        <section key={`${group.weekdayLabel}-${group.dateLabel}`}>
                          <div className="mb-3">
                            <h3
                              className="text-2xl font-bold uppercase tracking-wide sm:text-3xl"
                              style={{
                                color: Colors.accent,
                                fontFamily: 'var(--font-fjalla-one)',
                              }}
                            >
                              {group.weekdayLabel}
                            </h3>
                            <p
                              className="mt-0.5 text-sm"
                              style={{
                                color: 'rgba(249, 247, 242, 0.65)',
                                fontFamily: 'var(--font-be-vietnam-pro)',
                              }}
                            >
                              {group.dateLabel}
                            </p>
                          </div>
                          <ul className="flex flex-col">
                            {group.items.map((item) => (
                              <li key={item.id}>
                                <ExploreTeaserRow item={item} />
                              </li>
                            ))}
                          </ul>
                        </section>
                      ))}
                    </div>
                  )
                ) : teasers.length === 0 ? (
                  <p
                    className="text-base leading-relaxed"
                    style={{ color: 'rgba(249, 247, 242, 0.65)', fontFamily: 'var(--font-be-vietnam-pro)' }}
                  >
                    {emptyMessage}
                  </p>
                ) : (
                  <ul className="flex flex-col">
                    {teasers.map((item) => (
                      <li key={item.id}>
                        <ExploreTeaserRow item={item} />
                      </li>
                    ))}
                  </ul>
                )}

                <div className="mt-8 border-t border-white/10 pt-6">
                  <Link
                    href={active.href}
                    className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-[0.16em] transition-opacity hover:opacity-85"
                    style={{
                      color: Colors.primaryDark,
                      backgroundColor: Colors.accent,
                      fontFamily: 'var(--font-fjalla-one)',
                      padding: '0.7rem 1.15rem',
                    }}
                  >
                    Open {active.label} page
                  </Link>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div className="relative z-[1] mx-auto max-w-7xl px-6 pb-16 sm:px-10 lg:px-12">
        <HoppeningsAppPromo region={cityName} />
      </div>

      <HoppeningsAppPromoModal region={cityName} />
    </div>
  )
}
