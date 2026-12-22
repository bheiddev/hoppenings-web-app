import type { ReactNode } from 'react'
import Link from 'next/link'
import { Colors } from '@/lib/colors'
import { AuthNavActions } from '@/components/AuthNavActions'
import {
  PoshBreweryCarousel,
  PoshBreweryCarouselMobile,
  type PoshBreweryImage,
} from '@/components/PoshBreweryCarousel'

export type PoshLandingLink = {
  label: string
  href: string
}

type PoshLandingProps = {
  eyebrow?: string
  title: ReactNode
  subtitle: string
  links: PoshLandingLink[]
  linksAriaLabel: string
  /** @deprecated No longer pulls under the nav (solid sticky header). */
  accountForNav?: boolean
  /** Optional brewery photos for a right-side visual (region landings). */
  breweryImages?: PoshBreweryImage[]
  /** Optional arbitrary element for the right column (e.g. a map). Takes precedence over breweryImages on desktop. */
  rightVisual?: ReactNode
  /** Optional element rendered between the subtitle and region links (e.g. LiveClock). */
  aboveLinks?: ReactNode
  children?: ReactNode
}

export function PoshLanding({
  eyebrow,
  title,
  subtitle,
  links,
  linksAriaLabel,
  accountForNav: _accountForNav = false,
  breweryImages = [],
  rightVisual,
  aboveLinks,
  children,
}: PoshLandingProps) {
  const heightClass = 'min-h-screen'
  const hasVisual = breweryImages.length > 0 || !!rightVisual

  return (
    <div
      className={`relative ${heightClass} overflow-hidden`}
      style={{ backgroundColor: Colors.primaryDark }}
    >
      {children}

      <header className="absolute inset-x-0 top-0 z-20">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-end px-6 sm:px-10 lg:px-12">
          <AuthNavActions />
        </div>
      </header>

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

      <div
        className={`relative z-[1] mx-auto grid ${heightClass} max-w-7xl ${
          hasVisual ? 'lg:grid-cols-[minmax(0,1fr)_minmax(280px,42%)]' : ''
        }`}
      >
        <div
          className={`flex flex-col justify-center px-6 py-16 sm:px-10 lg:px-12 ${
            hasVisual ? 'lg:pr-8' : ''
          }`}
        >
          {eyebrow ? (
            <p
              className="hop-home-fade text-[11px] sm:text-xs font-semibold uppercase tracking-[0.35em] mb-5"
              style={{ color: Colors.accent, fontFamily: 'var(--font-be-vietnam-pro)' }}
            >
              {eyebrow}
            </p>
          ) : null}

          <h1
            className="hop-home-fade hop-home-delay-1 mb-6"
            style={{ color: Colors.textOnDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            {title}
          </h1>

          <p
            className="hop-home-fade hop-home-delay-2 max-w-md text-base sm:text-lg leading-relaxed mb-10 sm:mb-12"
            style={{ color: 'rgba(249, 247, 242, 0.78)', fontFamily: 'var(--font-be-vietnam-pro)' }}
          >
            {subtitle}
          </p>

          {rightVisual ? (
            <div className="lg:hidden mb-6 rounded-xl overflow-hidden" style={{ minHeight: 220 }}>
              {rightVisual}
            </div>
          ) : breweryImages.length > 0 ? (
            <PoshBreweryCarouselMobile images={breweryImages} />
          ) : null}

          {aboveLinks ?? null}

          <nav
            className="hop-home-fade hop-home-delay-3 flex flex-col items-start gap-1 sm:gap-2"
            aria-label={linksAriaLabel}
          >
            {links.map((item, index) => (
              <Link
                key={item.href}
                href={item.href}
                className="hop-home-region relative inline-flex items-baseline gap-4 py-2"
                style={{
                  animationDelay: `${0.35 + index * 0.08}s`,
                  opacity: 0.92,
                }}
              >
                <span
                  className="text-[10px] sm:text-xs font-medium tabular-nums tracking-[0.2em]"
                  style={{ color: Colors.accent, fontFamily: 'var(--font-be-vietnam-pro)' }}
                >
                  {String(index + 1).padStart(2, '0')}
                </span>
                <span
                  className="hop-home-region-label text-2xl sm:text-4xl lg:text-5xl font-bold uppercase tracking-wide"
                  style={{ fontFamily: 'var(--font-fjalla-one)' }}
                >
                  {item.label}
                </span>
              </Link>
            ))}
          </nav>
        </div>

        {hasVisual ? (
          <div className="hop-home-fade hop-home-delay-2 relative hidden lg:block lg:h-full" style={{ minHeight: 'min(70vh, 640px)' }}>
            {rightVisual ?? <PoshBreweryCarousel images={breweryImages} />}
          </div>
        ) : null}
      </div>
    </div>
  )
}
