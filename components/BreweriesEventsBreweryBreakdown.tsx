'use client'

import { useEffect, useId, useMemo, useState } from 'react'
import { Colors } from '@/lib/colors'
import { BreweryWithData, breweryAnchorId } from '@/lib/breweriesEventsRegions'
import { adminVisibleEvents, shouldShowEventInAdmin } from '@/lib/utils'

interface BreweriesEventsBreweryBreakdownProps {
  regionBreweries: BreweryWithData[]
  hideIds?: boolean
  hideProposed?: boolean
}

interface BreweryBreakdownRow {
  breweryId: string
  breweryName: string
  events: number
  proposed: number
  releases: number
  proposedBeers: number
  deals: number
}

function Stat({ label, value, highlight = false }: { label: string; value: number; highlight?: boolean }) {
  return (
    <span className="flex items-baseline gap-0.5">
      <span className="text-[10px] uppercase tracking-wide" style={{ color: Colors.textSecondary }}>
        {label}
      </span>
      <span
        className="text-sm font-semibold tabular-nums"
        style={{ color: highlight ? Colors.primaryDark : Colors.textDark }}
      >
        {value}
      </span>
    </span>
  )
}

function BreweryBreakdownEntry({
  row,
  onNavigate,
  hideProposed = false,
}: {
  row: BreweryBreakdownRow
  onNavigate: () => void
  hideProposed?: boolean
}) {
  const needsReview = !hideProposed && (row.proposed > 0 || row.proposedBeers > 0)

  return (
    <div
      className="border-b py-2 last:border-b-0"
      style={{
        borderColor: Colors.dividerLight,
        ...(needsReview ? { borderLeftWidth: 2, borderLeftColor: Colors.accent, paddingLeft: 8 } : {}),
      }}
    >
      <div className="flex items-center gap-1.5 leading-snug">
        {needsReview && (
          <span className="shrink-0 text-[8px] leading-none" style={{ color: Colors.accent }}>●</span>
        )}
        <a
          href={`#${breweryAnchorId(row.breweryId)}`}
          onClick={onNavigate}
          className="text-sm font-medium underline hover:opacity-80"
          style={{ color: Colors.primaryDark }}
        >
          {row.breweryName}
        </a>
      </div>

      <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-0">
        <Stat label="Events" value={row.events} />
        <Stat label="Releases" value={row.releases} />
        <Stat label="Deals" value={row.deals} />
      </div>

      {/* Proposed items on a second line — only shown if present */}
      {!hideProposed && (row.proposed > 0 || row.proposedBeers > 0) && (
        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-3 gap-y-0">
          {row.proposed > 0 && <Stat label="Proposed Events" value={row.proposed} highlight />}
          {row.proposedBeers > 0 && <Stat label="Proposed Beers" value={row.proposedBeers} highlight />}
        </div>
      )}
    </div>
  )
}

export function BreweriesEventsBreweryBreakdown({
  regionBreweries,
  hideIds = false,
  hideProposed = false,
}: BreweriesEventsBreweryBreakdownProps) {
  const [open, setOpen] = useState(false)
  const titleId = useId()

  const rows: BreweryBreakdownRow[] = useMemo(() => {
    const mapped = regionBreweries.map((row) => ({
      breweryId: row.brewery.id,
      breweryName: row.brewery.location?.trim()
        ? `${row.brewery.name} · ${row.brewery.location.trim()}`
        : row.brewery.name,
      events: adminVisibleEvents(row.events).length,
      proposed: row.proposedEvents.filter((proposed) =>
        proposed.event_date?.trim()
          ? shouldShowEventInAdmin({
              event_date: proposed.event_date,
              is_recurring: Boolean(proposed.is_recurring),
              is_recurring_biweekly: Boolean(proposed.is_recurring_biweekly),
              is_recurring_monthly: Boolean(proposed.is_recurring_monthly),
            })
          : true
      ).length,
      releases: row.releases.length,
      proposedBeers: row.proposedBeerReleases.filter((p) => {
        if (!p.release_date) return true
        const cutoff = new Date()
        cutoff.setDate(cutoff.getDate() - 7)
        return new Date(p.release_date) >= cutoff
      }).length,
      deals: row.happyHourDeals.filter((d) => {
        if (!d.deal_date) return true // recurring deal — always future
        const today = new Date().toISOString().slice(0, 10)
        return d.deal_date >= today
      }).length,
    }))

    // Breweries needing review float to the top, then alphabetical within each group
    return mapped.sort((a, b) => {
      const aNeedsReview = !hideProposed && (a.proposed > 0 || a.proposedBeers > 0)
      const bNeedsReview = !hideProposed && (b.proposed > 0 || b.proposedBeers > 0)
      if (aNeedsReview !== bNeedsReview) return aNeedsReview ? -1 : 1
      return a.breweryName.localeCompare(b.breweryName)
    })
  }, [regionBreweries, hideProposed])

  const needsReviewCount = hideProposed
    ? 0
    : rows.filter((r) => r.proposed > 0 || r.proposedBeers > 0).length

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [open])

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed left-0 top-1/2 z-40 -translate-y-1/2 px-2.5 py-5 shadow-md transition-opacity hover:opacity-90"
        style={{
          backgroundColor: Colors.primaryDark,
          color: Colors.onPrimary,
          fontFamily: 'var(--font-fjalla-one)',
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <span
          className="block text-xs font-bold uppercase tracking-[0.18em]"
          style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
        >
          Breweries · {rows.length}
          {needsReviewCount > 0 ? ` · ${needsReviewCount} to review` : ''}
        </span>
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex">
          <button
            type="button"
            className="absolute inset-0 bg-black/45"
            aria-label="Close brewery list"
            onClick={() => setOpen(false)}
          />

          <aside
            className="hop-admin-drawer-panel relative z-[1] flex h-full w-[min(100vw,22rem)] flex-col shadow-2xl sm:w-[24rem]"
            style={{ backgroundColor: Colors.surface }}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
          >
            <div
              className="flex items-start justify-between gap-3 border-b px-4 py-3"
              style={{ borderColor: Colors.dividerLight }}
            >
              <div className="min-w-0">
                <p
                  id={titleId}
                  className="text-lg font-bold uppercase tracking-wide"
                  style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
                >
                  Breweries
                </p>
                <p className="mt-0.5 text-xs" style={{ color: Colors.textSecondary }}>
                  {needsReviewCount > 0
                    ? `${needsReviewCount} need${needsReviewCount === 1 ? 's' : ''} review · ${rows.length} total`
                    : hideProposed
                    ? 'Jump to events & releases'
                    : 'Jump to events, proposed & releases'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="shrink-0 px-2 py-1 text-sm font-semibold underline hover:opacity-80"
                style={{ color: Colors.primaryDark }}
              >
                Close
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-4 py-1">
              {rows.length === 0 ? (
                <p className="py-6 text-sm" style={{ color: Colors.textSecondary }}>
                  No breweries in this region.
                </p>
              ) : (
                rows.map((row) => (
                  <BreweryBreakdownEntry
                    key={row.breweryId}
                    row={row}
                    hideProposed={hideProposed}
                    onNavigate={() => setOpen(false)}
                  />
                ))
              )}
            </div>
          </aside>
        </div>
      ) : null}
    </>
  )
}
