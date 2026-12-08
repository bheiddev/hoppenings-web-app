import { Metadata } from 'next'
import { Colors } from '@/lib/colors'
import { AdminHomeRouter } from '@/components/admin/AdminHomeRouter'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Content Admin | Hoppenings',
  description: 'Admin overview of events and beer releases by region.',
}

export default function AdminPage() {
  return (
    <div className="min-h-screen" style={{ backgroundColor: Colors.surfaceMedium }}>
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <AdminHomeRouter />
      </div>
    </div>
  )
}
