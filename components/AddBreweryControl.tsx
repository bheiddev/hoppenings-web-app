'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Colors } from '@/lib/colors'
import { AdminButton } from '@/components/breweriesEventsAdminButtons'
import { BreweryFormModal } from '@/components/BreweryFormModal'
import { BreweryAgentControl } from '@/components/admin/BreweryAgentControl'
import { SocialFillControl } from '@/components/admin/SocialFillControl'
import { NormalizeLocationsControl } from '@/components/admin/NormalizeLocationsControl'
import { BulkHoursSyncControl } from '@/components/admin/BulkHoursSyncControl'
import { BulkEventsSyncControl } from '@/components/admin/BulkEventsSyncControl'

/**
 * Region-scoped create panel — three-column grid with Add brewery,
 * AI Brewery Finder, and Fill Web & Instagram exposed directly.
 */
export function AddBreweryControl({ regionLabel }: { regionLabel: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-4 items-start">
        {/* Col 1: Manual add */}
        <div
          className="border rounded-lg p-4 space-y-3"
          style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
        >
          <div className="space-y-1">
            <h3
              className="text-lg font-semibold"
              style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
            >
              Add brewery
            </h3>
            <p className="text-sm leading-relaxed" style={{ color: Colors.textSecondary }}>
              Create a new <span className="font-mono text-xs">breweries</span> row for{' '}
              <strong style={{ color: Colors.textDark }}>{regionLabel}</strong>, set hours, and
              upload brewery / tap images.
            </p>
          </div>
          <AdminButton variant="add" onClick={() => setOpen(true)}>
            Add brewery
          </AdminButton>
        </div>

        {/* Col 2: AI Brewery Finder */}
        <BreweryAgentControl regionLabel={regionLabel} />

        {/* Col 3: Fill Web & Instagram */}
        <SocialFillControl regionLabel={regionLabel} />

        {/* Col 4: Normalize location labels */}
        <NormalizeLocationsControl regionLabel={regionLabel} />

        {/* Col 5: Bulk sync hours from Google */}
        <BulkHoursSyncControl regionLabel={regionLabel} />

        {/* Col 6: Bulk sync all saved crawlers */}
        <BulkEventsSyncControl regionLabel={regionLabel} />
      </div>

      {open ? (
        <BreweryFormModal
          regionLabel={regionLabel}
          onClose={() => setOpen(false)}
          onCreated={() => {
            setOpen(false)
            router.refresh()
          }}
        />
      ) : null}
    </>
  )
}
