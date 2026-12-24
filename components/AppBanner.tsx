'use client'

import { useState, useEffect, useRef } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Colors } from '@/lib/colors'

const APP_STORE_URL = 'https://apps.apple.com/us/app/hoppenings/id6749239343'
const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.breweryevents.app'
const PHONE_SRC = '/HoppeningsIphoneBent.png'

const BENEFITS = [
  { title: "Tonight's Events", detail: 'Live music, trivia, food trucks, and taproom happenings near you.' },
  { title: 'New Beer Releases', detail: "Know what's pouring before you walk in." },
  { title: 'The Full Brewery Experience', detail: 'Happy hours, deals, and everything on tap — all in one place.' },
]

function StoreBadges() {
  return (
    <div className="flex items-center justify-center gap-2 sm:gap-3">
      <Link
        href={APP_STORE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="hover:opacity-80 transition-opacity"
      >
        <Image
          src="/AppleAppStore.png"
          alt="Download on the App Store"
          width={120}
          height={40}
          className="h-6 w-auto sm:h-8"
          unoptimized
        />
      </Link>
      <Link
        href={PLAY_STORE_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="hover:opacity-80 transition-opacity"
      >
        <Image
          src="/googleplaytan.png"
          alt="Get it on Google Play"
          width={135}
          height={40}
          className="h-6 w-auto sm:h-8"
          unoptimized
        />
      </Link>
    </div>
  )
}

function StoreCtas() {
  const className =
    'inline-flex w-full items-center justify-center text-center text-xs font-bold uppercase tracking-[0.14em] transition-opacity hover:opacity-85 sm:text-sm'
  const style = {
    color: Colors.primaryDark,
    backgroundColor: Colors.accent,
    fontFamily: 'var(--font-fjalla-one)',
    padding: '0.7rem 1rem',
  } as const

  return (
    <div className="flex w-[140px] shrink-0 flex-col justify-center gap-2 self-center sm:w-[168px] sm:gap-3">
      <Link href={APP_STORE_URL} target="_blank" rel="noopener noreferrer" className={className} style={style}>
        Download for Apple
      </Link>
      <Link href={PLAY_STORE_URL} target="_blank" rel="noopener noreferrer" className={className} style={style}>
        Download for Google
      </Link>
    </div>
  )
}

export default function AppBanner() {
  const pathname = usePathname()
  const [enabled, setEnabled] = useState(false)
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const dismissed = localStorage.getItem('appBannerDismissed')
    if (!dismissed) setEnabled(true)
  }, [])

  useEffect(() => {
    if (!enabled) {
      document.body.style.paddingBottom = '0'
      return
    }
    document.body.style.paddingBottom = open ? '0' : '72px'
    return () => {
      document.body.style.paddingBottom = '0'
    }
  }, [enabled, open])

  // Click outside the banner closes the expanded ad (open still requires an explicit click).
  useEffect(() => {
    if (!enabled || !open) return
    const onPointerDown = (e: PointerEvent) => {
      const el = rootRef.current
      if (!el) return
      if (!el.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [enabled, open])

  const handleDismiss = (e: React.MouseEvent) => {
    e.stopPropagation()
    setEnabled(false)
    setOpen(false)
    localStorage.setItem('appBannerDismissed', 'true')
  }

  if (
    pathname === '/collab-fest-ad' ||
    pathname === '/checkin' ||
    pathname.startsWith('/checkin/') ||
    pathname === '/perks' ||
    pathname.startsWith('/perks/') ||
    /^\/breweries\/[^/]+/.test(pathname)
  ) {
    return null
  }
  if (!enabled) return null

  return (
    <div
      ref={rootRef}
      className="fixed bottom-0 left-0 right-0 z-50 shadow-[0_-8px_28px_rgba(0,0,0,0.35)]"
      style={{ backgroundColor: Colors.backgroundDark }}
    >
      {!open ? (
        <div className="flex w-full items-center justify-center gap-4 px-4 py-3 sm:px-8">
          <div className="flex min-w-0 flex-1 flex-col items-center text-center">
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="inline-flex items-center justify-center gap-1.5 transition-opacity hover:opacity-90"
              aria-expanded={false}
              aria-controls="hoppenings-app-banner-panel"
            >
              <span
                className="text-[11px] font-semibold uppercase tracking-[0.2em]"
                style={{ color: Colors.accent, fontFamily: 'var(--font-be-vietnam-pro)' }}
              >
                Get the app
              </span>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden>
                <path
                  d="M7 14l5-5 5 5"
                  stroke={Colors.accent}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>

            <p
              className="mt-1 max-w-xl text-xs font-semibold sm:text-sm"
              style={{ color: Colors.accent, fontFamily: 'var(--font-be-vietnam-pro)' }}
            >
              Download the Hoppenings mobile app for the full experience.
            </p>
          </div>

          <div className="flex flex-shrink-0 items-center gap-2 sm:gap-3">
            <StoreBadges />
            <button
              type="button"
              onClick={handleDismiss}
              className="p-1 hover:opacity-70 transition-opacity"
              aria-label="Dismiss app banner"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" style={{ color: Colors.textOnDark }}>
                <path
                  d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"
                  fill="currentColor"
                />
              </svg>
            </button>
          </div>
        </div>
      ) : (
        <div id="hoppenings-app-banner-panel" className="relative w-full px-4 pb-4 pt-3 sm:px-8">
          <div
            className="pointer-events-none absolute inset-0"
            aria-hidden
            style={{
              background: `
                radial-gradient(ellipse 70% 80% at 8% 20%, rgba(248, 199, 1, 0.12) 0%, transparent 55%),
                radial-gradient(ellipse 50% 60% at 95% 80%, rgba(93, 37, 37, 0.45) 0%, transparent 50%)
              `,
            }}
          />

          <div className="relative z-[1] mb-2 flex items-center justify-center">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="inline-flex items-center justify-center gap-1.5 transition-opacity hover:opacity-90"
              aria-expanded
              aria-controls="hoppenings-app-banner-panel"
            >
              <span
                className="text-[11px] font-semibold uppercase tracking-[0.2em]"
                style={{ color: Colors.accent, fontFamily: 'var(--font-be-vietnam-pro)' }}
              >
                Get the app
              </span>
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden className="rotate-180">
                <path
                  d="M7 14l5-5 5 5"
                  stroke={Colors.accent}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              className="absolute right-0 top-0 p-1 hover:opacity-70 transition-opacity"
              aria-label="Dismiss app banner"
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" style={{ color: Colors.textOnDark }}>
                <path
                  d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"
                  fill="currentColor"
                />
              </svg>
            </button>
          </div>

          <div className="relative z-[1] flex items-end justify-center gap-6 sm:gap-8 md:gap-12">
            <div className="min-w-0 max-w-xl flex-1 self-start text-center">
              <h2
                className="mb-2 text-xl font-bold uppercase tracking-wide sm:text-2xl"
                style={{ color: Colors.textOnDark, fontFamily: 'var(--font-fjalla-one)' }}
              >
                Everything Hoppening in your pocket
              </h2>
              <p
                className="mb-3 text-sm leading-relaxed"
                style={{ color: 'rgba(249, 247, 242, 0.75)', fontFamily: 'var(--font-be-vietnam-pro)' }}
              >
                Download Hoppenings for taproom events, beer releases, and what&apos;s on tonight — powered by the same data you see here.
              </p>

              <ul className="hidden text-left sm:block">
                {BENEFITS.map((item) => (
                  <li key={item.title} className="border-t border-white/10 py-2">
                    <p
                      className="text-sm font-bold uppercase tracking-wide"
                      style={{ color: Colors.textOnDark, fontFamily: 'var(--font-fjalla-one)' }}
                    >
                      {item.title}
                    </p>
                    <p
                      className="mt-0.5 text-xs"
                      style={{ color: 'rgba(249, 247, 242, 0.65)', fontFamily: 'var(--font-be-vietnam-pro)' }}
                    >
                      {item.detail}
                    </p>
                  </li>
                ))}
              </ul>
            </div>

            <div className="relative w-[110px] shrink-0 sm:w-[150px] md:w-[180px]">
              <Image
                src={PHONE_SRC}
                alt="Hoppenings app on iPhone"
                width={1857}
                height={3096}
                className="h-auto max-h-[320px] w-full object-contain object-bottom"
                sizes="(max-width: 640px) 110px, (max-width: 768px) 150px, 180px"
              />
            </div>

            <StoreCtas />
          </div>
        </div>
      )}
    </div>
  )
}
