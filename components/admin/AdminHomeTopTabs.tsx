'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useStaffTheme } from '@/components/admin/StaffTheme'

const TAB_STORAGE_KEY = 'hoppenings-admin-home-tab'

export type AdminHomeTab = {
  id: string
  label: string
  panel: ReactNode
  /** Brewery count — shown in the region dropdown. */
  count?: number
  /** State/region group for sorting (e.g. "Colorado", "Pacific Northwest"). */
  group?: string
  /** Sort index for the group — lower numbers appear first. */
  groupOrder?: number
}

function readStoredTab(validIds: Set<string>, fallback: string): string {
  if (typeof window === 'undefined') return fallback
  try {
    const stored = sessionStorage.getItem(TAB_STORAGE_KEY)
    if (stored && validIds.has(stored)) return stored
  } catch {
    // ignore
  }
  return fallback
}

export function AdminHomeTopTabs({
  tabs,
  defaultTabId,
}: {
  tabs: AdminHomeTab[]
  defaultTabId?: string
}) {
  const fallback =
    (defaultTabId && tabs.some((t) => t.id === defaultTabId) ? defaultTabId : null) ??
    tabs[0]?.id ??
    ''
  const validIds = new Set(tabs.map((t) => t.id))

  const [tab, setTab] = useState(fallback)

  useEffect(() => {
    setTab(readStoredTab(validIds, fallback))
    // Restore once after mount so a remount (auth gate) returns to the last tab.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only
  }, [])

  function selectTab(id: string) {
    setTab(id)
    try {
      sessionStorage.setItem(TAB_STORAGE_KEY, id)
    } catch {
      // ignore
    }
  }

  const active = tabs.find((t) => t.id === tab) ?? tabs[0]
  const { colors } = useStaffTheme()
  const [regionOpen, setRegionOpen] = useState(false)
  const dropdownRef = useRef<HTMLDivElement>(null)

  // Close dropdown on outside click
  useEffect(() => {
    if (!regionOpen) return
    function handleClick(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setRegionOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClick)
    return () => document.removeEventListener('mousedown', handleClick)
  }, [regionOpen])

  if (!active) return null

  const regularTabs = tabs.filter((t) => !t.id.startsWith('region:'))
  const regionTabs = tabs
    .filter((t) => t.id.startsWith('region:'))
    .sort((a, b) => {
      const groupDiff = (a.groupOrder ?? 999) - (b.groupOrder ?? 999)
      if (groupDiff !== 0) return groupDiff
      return (b.count ?? 0) - (a.count ?? 0)
    })
  const activeRegion = regionTabs.find((t) => t.id === active.id)

  return (
    <div className="mb-10">
      <div
        className="flex flex-wrap gap-2 mb-4"
        role="tablist"
        aria-label="Content Admin overview"
      >
        {regularTabs.map((t) => {
          const selected = t.id === active.id
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => selectTab(t.id)}
              className="px-4 py-2 text-sm font-semibold border transition-opacity hover:opacity-90"
              style={{
                borderColor: selected ? colors.primaryDark : colors.divider,
                backgroundColor: selected ? colors.primaryDark : colors.surface,
                color: selected ? colors.onPrimary : colors.textDark,
                fontFamily: 'var(--font-fjalla-one)',
              }}
            >
              {t.label}
            </button>
          )
        })}

        {regionTabs.length > 0 && (
          <div ref={dropdownRef} className="relative">
            <button
              type="button"
              onClick={() => setRegionOpen((o) => !o)}
              className="px-4 py-2 text-sm font-semibold border transition-opacity hover:opacity-90 flex items-center gap-2"
              style={{
                borderColor: activeRegion ? colors.primaryDark : colors.divider,
                backgroundColor: activeRegion ? colors.primaryDark : colors.surface,
                color: activeRegion ? colors.onPrimary : colors.textDark,
                fontFamily: 'var(--font-fjalla-one)',
              }}
            >
              {activeRegion
                ? activeRegion.label.replace(/ Content$/, '')
                : 'Regions'}
              <span style={{ fontSize: 10, opacity: 0.75 }}>▾</span>
            </button>

            {regionOpen && (
              <div
                className="absolute left-0 top-full mt-1 z-50 rounded border overflow-y-auto"
                style={{
                  backgroundColor: colors.surface,
                  borderColor: colors.divider,
                  minWidth: 240,
                  maxHeight: 480,
                  boxShadow: '0 4px 16px rgba(0,0,0,0.15)',
                }}
              >
                {regionTabs.map((t, i) => {
                  const selected = t.id === active.id
                  const regionName = t.label.replace(/ Content$/, '')
                  const prevGroup = i > 0 ? regionTabs[i - 1].group : null
                  const showGroupHeader = t.group && t.group !== prevGroup
                  return (
                    <div key={t.id}>
                      {showGroupHeader && (
                        <div
                          className="px-4 pt-2 pb-1 text-[10px] font-bold uppercase tracking-widest"
                          style={{ color: colors.textSecondary, borderTop: i > 0 ? `1px solid ${colors.divider}` : undefined }}
                        >
                          {t.group}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => { selectTab(t.id); setRegionOpen(false) }}
                        className="w-full text-left px-4 py-2 text-sm flex items-center justify-between gap-4 hover:opacity-80"
                        style={{
                          backgroundColor: selected ? colors.primaryDark : 'transparent',
                          color: selected ? colors.onPrimary : colors.textDark,
                          fontFamily: 'var(--font-fjalla-one)',
                          fontWeight: selected ? 700 : 500,
                        }}
                      >
                        <span>{regionName}</span>
                        {t.count !== undefined && (
                          <span
                            className="text-xs rounded-full px-2 py-0.5 shrink-0"
                            style={{
                              backgroundColor: selected ? 'rgba(255,255,255,0.2)' : colors.divider,
                              color: selected ? colors.onPrimary : colors.textSecondary,
                            }}
                          >
                            {t.count}
                          </span>
                        )}
                      </button>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <div role="tabpanel">{active.panel}</div>
    </div>
  )
}
