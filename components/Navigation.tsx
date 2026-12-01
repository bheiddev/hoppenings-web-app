'use client'

import Image from 'next/image'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import { Colors } from '@/lib/colors'
import { useAuth } from '@/components/auth/AuthProvider'
import { canAccessContentAdmin } from '@/lib/auth/adminAccess'
import { AdminSpinner } from '@/components/breweriesEventsAdminButtons'

export default function Navigation() {
  const pathname = usePathname()
  const router = useRouter()
  const { isAuthenticated, profile, isLoading } = useAuth()
  const isAdminSection = pathname === '/admin' || pathname.startsWith('/admin/')
  const showAdminLink = canAccessContentAdmin(profile) && !isAdminSection
  const [adminPending, startAdminTransition] = useTransition()
  const [adminClicked, setAdminClicked] = useState(false)
  const adminLoading = adminPending || adminClicked

  useEffect(() => {
    if (isAdminSection) setAdminClicked(false)
  }, [isAdminSection])

  // Landing-style brewery pages, ad spots, check-in QR funnel, and the region-picker home own the full viewport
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

          <div className="flex items-center gap-3">
            {!isLoading &&
              (isAuthenticated ? (
                <>
                  {showAdminLink ? (
                    <button
                      type="button"
                      disabled={adminLoading}
                      aria-busy={adminLoading || undefined}
                      onClick={() => {
                        setAdminClicked(true)
                        startAdminTransition(() => {
                          router.push('/admin')
                        })
                      }}
                      className={`inline-flex items-center gap-2 rounded border px-3 py-1.5 text-sm font-medium transition-opacity hover:opacity-90 ${
                        adminLoading ? 'cursor-wait opacity-90' : ''
                      }`}
                      style={{
                        color: Colors.textOnDark,
                        borderColor: 'rgba(255,255,255,0.35)',
                        fontFamily: 'var(--font-be-vietnam-pro)',
                      }}
                    >
                      {adminLoading ? <AdminSpinner className="h-3.5 w-3.5" /> : null}
                      {adminLoading ? 'Loading…' : 'Admin'}
                    </button>
                  ) : null}
                  <Link
                    href="/profile"
                    className="rounded border px-3 py-1.5 text-sm font-medium transition-opacity hover:opacity-90"
                    style={{
                      color: Colors.textOnDark,
                      borderColor: 'rgba(255,255,255,0.35)',
                      fontFamily: 'var(--font-be-vietnam-pro)',
                    }}
                  >
                    {profile?.display_name?.trim() || 'Profile'}
                  </Link>
                </>
              ) : (
                <Link
                  href="/auth/sign-in"
                  className="rounded px-3 py-1.5 text-sm font-semibold uppercase transition-opacity hover:opacity-90"
                  style={{
                    color: Colors.primaryDark,
                    backgroundColor: Colors.accent,
                    fontFamily: 'var(--font-fjalla-one)',
                    letterSpacing: '0.04em',
                  }}
                >
                  Sign in
                </Link>
              ))}
          </div>
        </div>
      </div>
    </nav>
  )
}
