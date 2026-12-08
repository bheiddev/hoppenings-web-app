'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import { Colors } from '@/lib/colors'
import { useAuth } from '@/components/auth/AuthProvider'
import { canAccessAdminShell, canAccessContentAdmin } from '@/lib/auth/adminAccess'
import { AdminSpinner } from '@/components/breweriesEventsAdminButtons'

/** Sign in / Profile / Admin controls used in the site header. */
export function AuthNavActions() {
  const pathname = usePathname()
  const router = useRouter()
  const { isAuthenticated, profile, isLoading } = useAuth()
  const isAdminSection = pathname === '/admin' || pathname.startsWith('/admin/')
  const showAdminLink = canAccessAdminShell(profile) && !isAdminSection
  const [adminPending, startAdminTransition] = useTransition()
  const [adminClicked, setAdminClicked] = useState(false)
  const adminLoading = adminPending || adminClicked

  useEffect(() => {
    if (isAdminSection) setAdminClicked(false)
  }, [isAdminSection])

  if (isLoading) return null

  if (isAuthenticated) {
    return (
      <div className="flex items-center gap-3">
        {showAdminLink ? (
          <button
            type="button"
            disabled={adminLoading}
            aria-busy={adminLoading || undefined}
            onClick={() => {
              setAdminClicked(true)
              startAdminTransition(() => {
                router.push(canAccessContentAdmin(profile) ? '/admin/content' : '/admin')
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
      </div>
    )
  }

  return (
    <Link
      href={`/auth/sign-in${pathname && pathname !== '/' ? `?next=${encodeURIComponent(pathname)}` : ''}`}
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
  )
}
