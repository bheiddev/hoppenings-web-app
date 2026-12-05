'use client'

import Image from 'next/image'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Colors } from '@/lib/colors'
import { AuthNavActions } from '@/components/AuthNavActions'

export default function Navigation() {
  const pathname = usePathname()
  const isAdminSection = pathname === '/admin' || pathname.startsWith('/admin/')

  // Landing-style brewery pages, ad spots, check-in QR funnel, and the region-picker home
  // own the full viewport — those surfaces render AuthNavActions in their own header.
  if (
    pathname === '/' ||
    pathname === '/collab-fest-ad' ||
    pathname === '/checkin' ||
    pathname.startsWith('/checkin/') ||
    pathname === '/perks' ||
    pathname.startsWith('/perks/') ||
    /^\/breweries\/[^/]+/.test(pathname)
  ) {
    return null
  }

  return (
    <nav
      className="hop-site-nav sticky top-0 z-50"
      style={{ backgroundColor: Colors.primaryDark }}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between">
          <Link href={isAdminSection ? '/admin' : '/'} className="flex items-center gap-0">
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
                style={{ color: Colors.accent, fontFamily: 'var(--font-be-vietnam-pro)' }}
              >
                &lt;admin&gt;
              </span>
            ) : null}
          </Link>

          <AuthNavActions />
        </div>
      </div>
    </nav>
  )
}
