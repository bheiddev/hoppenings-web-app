'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useAuth } from '@/components/auth/AuthProvider'
import { StaffAdminHome } from '@/components/admin/StaffAdminHome'
import {
  canAccessBreweryStaffAdmin,
  canAccessContentAdmin,
} from '@/lib/auth/adminAccess'
import { Colors } from '@/lib/colors'

/**
 * `/admin` entry:
 * - Platform content admins → `/admin/content` (heavy server home, not rendered here)
 * - Brewery staff → Beta brewery-scoped home
 *
 * Important: do not server-render PlatformAdminHome for staff sessions — that used to
 * run the full statewide content graph on every /admin hit.
 */
export function AdminHomeRouter() {
  const router = useRouter()
  const { isLoading, profile } = useAuth()

  const isContentAdmin = canAccessContentAdmin(profile)
  const isStaff = canAccessBreweryStaffAdmin(profile)

  useEffect(() => {
    if (isLoading || profile === null) return
    if (isContentAdmin) {
      router.replace('/admin/content')
    }
  }, [isLoading, profile, isContentAdmin, router])

  if (isLoading || profile === null) {
    return (
      <div className="min-h-[40vh] flex items-center justify-center">
        <p className="text-sm" style={{ color: Colors.textSecondary }}>
          Loading admin…
        </p>
      </div>
    )
  }

  if (isContentAdmin) {
    return (
      <div className="min-h-[40vh] flex items-center justify-center">
        <p className="text-sm" style={{ color: Colors.textSecondary }}>
          Opening content admin…
        </p>
      </div>
    )
  }

  if (isStaff) {
    return <StaffAdminHome />
  }

  return (
    <div className="min-h-[40vh] flex items-center justify-center">
      <p className="text-sm" style={{ color: Colors.textSecondary }}>
        You do not have admin access.
      </p>
    </div>
  )
}
