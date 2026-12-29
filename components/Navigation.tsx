'use client'

import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Colors } from '@/lib/colors'
import { AuthNavActions } from '@/components/AuthNavActions'
import { useStaffNavBrand } from '@/components/admin/StaffNavBrand'

export default function Navigation() {
  const pathname = usePathname()
  const isAdminSection = pathname === '/admin' || pathname.startsWith('/admin/')
  const staffBrand = useStaffNavBrand()
  const showStaffBrand =
    isAdminSection && Boolean(staffBrand.name || staffBrand.logoOnDarkUrl)
  const headerBg = staffBrand.headerColor || Colors.primaryDark
  const headerAccent = staffBrand.accentColor || Colors.accent

  // Known non-city single-segment app routes that should keep the nav.
  const APP_ROUTES = new Set(['/events', '/releases', '/breweries', '/profile', '/connect-instagram'])

  // Landing-style brewery pages, ad spots, check-in QR funnel, region-picker home,
  // and city landing pages own the full viewport — render their own header or none at all.
  if (
    pathname === '/' ||
    pathname === '/collab-fest-ad' ||
    pathname === '/checkin' ||
    pathname.startsWith('/checkin/') ||
    pathname === '/perks' ||
    pathname.startsWith('/perks/') ||
    /^\/breweries\/[^/]+/.test(pathname) ||
    // City landing pages: single-segment slug paths that aren't known app routes
    (/^\/[a-z][a-z0-9-]+$/.test(pathname) && !APP_ROUTES.has(pathname))
  ) {
    return null
  }

  // Admin pages use max-w-[1600px]; match that so header edges align with content.
  const shellClass = isAdminSection
    ? 'mx-auto max-w-[1600px] px-4 sm:px-6 lg:px-8'
    : 'mx-auto max-w-7xl px-4 sm:px-6 lg:px-8'

  return (
    <nav className="hop-site-nav sticky top-0 z-50" style={{ backgroundColor: headerBg }}>
      <div className={shellClass}>
        <div className="flex h-16 items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3 sm:gap-4">
            <Link href={isAdminSection ? '/admin' : '/'} className="flex shrink-0 items-center gap-0">
              <span className="relative h-10 w-10 shrink-0">
                <Image
                  src="/HoppeningsLogo2White.png"
                  alt=""
                  fill
                  className="object-contain"
                  sizes="40px"
                  priority
                  aria-hidden
                />
              </span>
              <span
                className="text-3xl font-bold uppercase tracking-wide"
                style={{ color: Colors.textOnDark, fontFamily: 'var(--font-fjalla-one)' }}
              >
                Hoppenings
              </span>
              {isAdminSection ? (
                <span
                  className="ml-2 text-lg font-semibold lowercase tracking-wide"
                  style={{ color: headerAccent, fontFamily: 'var(--font-be-vietnam-pro)' }}
                >
                  &lt;admin&gt;
                </span>
              ) : null}
            </Link>

            {showStaffBrand ? (
              <div
                className="flex min-w-0 items-center gap-2.5 border-l pl-3 sm:pl-4"
                style={{ borderColor: 'rgba(255,255,255,0.22)' }}
              >
                {staffBrand.logoOnDarkUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={staffBrand.logoOnDarkUrl}
                    alt=""
                    className="h-8 sm:h-9 w-auto max-w-[120px] sm:max-w-[140px] object-contain"
                  />
                ) : staffBrand.name ? (
                  <span
                    className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-md text-sm font-bold"
                    style={{ backgroundColor: headerAccent, color: headerBg }}
                    aria-hidden
                  >
                    {staffBrand.name.trim().charAt(0).toUpperCase()}
                  </span>
                ) : null}
                {staffBrand.name ? (
                  <span
                    className="truncate text-base sm:text-lg font-semibold"
                    style={{ color: Colors.textOnDark, fontFamily: 'var(--font-fjalla-one)' }}
                  >
                    {staffBrand.name}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>

          <AuthNavActions />
        </div>
      </div>
    </nav>
  )
}
