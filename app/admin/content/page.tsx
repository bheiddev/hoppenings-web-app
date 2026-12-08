import { Metadata } from 'next'
import { Colors } from '@/lib/colors'
import { PlatformAdminHome } from '@/components/admin/PlatformAdminHome'
import { RequireAuth } from '@/components/auth/RequireAuth'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Content Admin | Hoppenings',
  description: 'Admin overview of events and beer releases by region.',
}

/** Full platform admin home — only loaded for content admins (not brewery staff). */
export default function PlatformAdminContentPage() {
  return (
    <RequireAuth requireAdmin>
      <div className="min-h-screen" style={{ backgroundColor: Colors.surfaceMedium }}>
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <PlatformAdminHome />
        </div>
      </div>
    </RequireAuth>
  )
}
