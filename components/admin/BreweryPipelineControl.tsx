'use client'

import { useRef, useState, useCallback, useEffect } from 'react'
import { Colors } from '@/lib/colors'
import { AdminSpinner } from '@/components/breweriesEventsAdminButtons'
import { supabase } from '@/lib/supabase'
import type { SyncEvent } from '@/lib/crawlerTypes'
import { ManualEventPaste } from '@/components/admin/ManualEventPaste'
import type { ReviewItem } from '@/app/api/pipeline/events-review/route'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type PipelineConfigMeta = {
  source_type: string
  enabled: boolean
  last_fetch_at: string | null
  last_fetch_result: Record<string, unknown> | null
  last_enrich_at: string | null
  last_enrich_result: Record<string, unknown> | null
  last_persist_at: string | null
  last_persist_result: Record<string, unknown> | null
  last_synced_at: string | null
  events_page_url?: string | null
}

type TabId = 'discover' | 'fetch' | 'shape' | 'review' | 'approve'
type TabStatus = 'idle' | 'running' | 'success' | 'error'
type LogLine = SyncEvent & { id: number }

type ConfigFound = { type: 'config_found'; config: unknown; eventsFound?: number; sampleTitles?: string[] }
type DiscoveryFailed = { type: 'discovery_failed'; reason: string }
type StreamEvent = SyncEvent | ConfigFound | DiscoveryFailed

const TABS: { id: TabId; num: number; label: string }[] = [
  { id: 'discover', num: 1, label: 'Discover' },
  { id: 'fetch',    num: 2, label: 'Fetch' },
  { id: 'shape',    num: 3, label: 'Shape & Prepare' },
  { id: 'review',   num: 4, label: 'Review' },
  { id: 'approve',  num: 5, label: 'Approve' },
]

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fmtTs(iso: string | null): string {
  if (!iso) return ''
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

// ---------------------------------------------------------------------------
// Log components (shared)
// ---------------------------------------------------------------------------

function LogLineEl({ event }: { event: LogLine }) {
  if (event.type === 'event_added')   return <div style={{ color: '#4ade80' }} className="my-0.5">✅ {event.date} — {event.title}</div>
  if (event.type === 'event_skipped') return <div style={{ color: '#555'    }} className="my-0.5">— {event.date} — {event.title} ({event.reason})</div>
  if (event.type === 'truck_added')   return <div style={{ color: '#60a5fa' }} className="my-0.5">🚚 {event.date} — {event.name}</div>
  if (event.type === 'truck_skipped') return <div style={{ color: '#555'    }} className="my-0.5">— {event.date} — {event.name} ({event.reason})</div>
  if (event.type === 'done')          return null
  if (event.type === 'error')         return <div style={{ color: '#f87171' }} className="my-0.5">❌ {event.message}</div>
  if (event.type === 'text') {
    const color = event.level === 'muted' ? '#666' : event.level === 'success' ? '#4ade80' : event.level === 'error' ? '#f87171' : '#d4d4d4'
    return <div style={{ color }} className="leading-5">{event.text}</div>
  }
  return null
}

function LogDrawer({ lines, running }: { lines: LogLine[]; running: boolean }) {
  if (lines.length === 0 && !running) return null
  return (
    <div className="rounded border overflow-y-auto text-xs font-mono mt-2"
      style={{ borderColor: Colors.dividerLight, backgroundColor: '#1A1A1A', maxHeight: 200, padding: '8px 10px' }}>
      {lines.map(line => <LogLineEl key={line.id} event={line} />)}
      {running && (
        <div className="flex items-center gap-2 mt-1" style={{ color: '#666' }}>
          <AdminSpinner className="h-3 w-3" /><span>working…</span>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Run button
// ---------------------------------------------------------------------------

function RunButton({ status, running, disabled, disabledReason, onClick, label = 'Run', runningLabel }: {
  status: TabStatus
  running: boolean
  disabled: boolean
  disabledReason?: string
  onClick: () => void
  label?: string
  runningLabel?: string
}) {
  const succeeded = status === 'success'
  return (
    <button
      type="button"
      disabled={disabled || running}
      onClick={onClick}
      title={disabled && disabledReason ? disabledReason : undefined}
      className="flex items-center gap-1.5 text-[11px] px-3 py-1 rounded font-semibold disabled:opacity-40 transition-colors"
      style={{
        backgroundColor: succeeded ? 'transparent' : Colors.primaryDark,
        color: succeeded ? Colors.primaryDark : Colors.onPrimary,
        border: `1px solid ${succeeded ? Colors.primaryDark : 'transparent'}`,
      }}
    >
      {running && <AdminSpinner className="h-3 w-3" />}
      {running ? (runningLabel ?? `${label}…`) : succeeded ? `Re-run` : label}
    </button>
  )
}

// ---------------------------------------------------------------------------
// Pipeline panel
// ---------------------------------------------------------------------------

interface PipelinePanelProps {
  breweryId: string
  breweryName: string
  websiteUrl: string | null
  config: PipelineConfigMeta | null
  onConfigRefresh: (cfg: PipelineConfigMeta | null) => void
}

function PipelinePanel({ breweryId, breweryName, websiteUrl, config, onConfigRefresh }: PipelinePanelProps) {
  const [activeTab, setActiveTab]   = useState<TabId>('discover')
  const [tabStatus, setTabStatus]   = useState<Record<TabId, TabStatus>>({
    discover: 'idle', fetch: 'idle', shape: 'idle', review: 'idle', approve: 'idle',
  })
  const [tabLogs, setTabLogs] = useState<Record<TabId, LogLine[]>>({
    discover: [], fetch: [], shape: [], review: [], approve: [],
  })
  const [runningTab, setRunningTab] = useState<TabId | null>(null)
  const [eventsPageUrl, setEventsPageUrl] = useState(config?.events_page_url ?? '')
  const [reviewItems, setReviewItems]     = useState<ReviewItem[] | null>(null)
  const [reviewLoading, setReviewLoading] = useState(false)
  const nextId = useRef(0)

  async function getToken(): Promise<string | null> {
    const { data: { session } } = await supabase.auth.getSession()
    return session?.access_token ?? null
  }

  const addLog = useCallback((tab: TabId, event: SyncEvent) => {
    setTabLogs(prev => ({ ...prev, [tab]: [...prev[tab], { ...event, id: nextId.current++ }] }))
  }, [])

  async function refreshConfig() {
    const token = await getToken()
    if (!token) return
    const res = await fetch(`/api/brewery-crawler-configs?breweryId=${breweryId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!res.ok) return
    const json = await res.json() as { events: PipelineConfigMeta | null }
    onConfigRefresh(json.events)
  }

  async function runStream(tab: TabId, url: string, body: Record<string, unknown>) {
    const token = await getToken()
    if (!token) { addLog(tab, { type: 'error', message: 'Not authenticated' }); return }

    setTabLogs(prev => ({ ...prev, [tab]: [] }))
    setRunningTab(tab)
    setTabStatus(prev => ({ ...prev, [tab]: 'running' }))

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      })

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
        addLog(tab, { type: 'error', message: err.error ?? `HTTP ${res.status}` })
        setTabStatus(prev => ({ ...prev, [tab]: 'error' }))
        setRunningTab(null)
        return
      }

      const reader = res.body!.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let terminalResult: boolean | null = null

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const event = JSON.parse(line.slice(6)) as StreamEvent
            if (event.type === 'config_found') {
              terminalResult = true
            } else if (event.type === 'discovery_failed') {
              terminalResult = false
              addLog(tab, { type: 'error', message: event.reason })
            } else if (event.type === 'done') {
              if (terminalResult === null) terminalResult = true
            } else if (event.type === 'error') {
              terminalResult = false
              addLog(tab, event as SyncEvent)
            } else {
              addLog(tab, event as SyncEvent)
            }
          } catch { /* malformed */ }
        }
      }

      if (terminalResult === true) {
        setTabStatus(prev => ({ ...prev, [tab]: 'success' }))
        await refreshConfig()
      } else {
        setTabStatus(prev => ({ ...prev, [tab]: 'error' }))
        if (terminalResult === null) {
          addLog(tab, { type: 'error', message: 'Stream ended without a result — the request may have timed out.' })
        }
      }
    } catch (err) {
      addLog(tab, { type: 'error', message: String(err) })
      setTabStatus(prev => ({ ...prev, [tab]: 'error' }))
    } finally {
      setRunningTab(null)
    }
  }

  async function loadReview() {
    setReviewLoading(true)
    setReviewItems(null)
    try {
      const token = await getToken()
      if (!token) return
      const res = await fetch(`/api/pipeline/events-review?breweryId=${breweryId}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!res.ok) return
      const json = await res.json() as { items: ReviewItem[] }
      setReviewItems(json.items)
    } finally {
      setReviewLoading(false)
    }
  }

  useEffect(() => {
    if (activeTab === 'review') void loadReview()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab])

  const anyRunning  = runningTab !== null
  const hasConfig   = Boolean(config)
  const hasFetched  = Boolean(config?.last_fetch_at)
  const hasEnriched = Boolean(config?.last_enrich_at)

  const logs    = tabLogs[activeTab]
  const status  = tabStatus[activeTab]
  const isRunning = runningTab === activeTab

  return (
    <div className="space-y-3">

      {/* ── Tab strip ── */}
      <div className="flex flex-wrap gap-1">
        {TABS.map(tab => {
          const isActive = activeTab === tab.id
          const tStatus  = tabStatus[tab.id]
          const badge    = tStatus === 'success' ? ' ✓' : tStatus === 'error' ? ' ✗' : tStatus === 'running' ? ' …' : ''
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className="text-[11px] px-2.5 py-1 rounded font-semibold transition-colors whitespace-nowrap"
              style={{
                backgroundColor: isActive ? Colors.primaryDark : 'transparent',
                color: isActive ? Colors.onPrimary : Colors.textMuted,
                border: `1px solid ${isActive ? Colors.primaryDark : Colors.dividerLight}`,
              }}
            >
              {tab.num} {tab.label}{badge}
            </button>
          )
        })}
      </div>

      {/* ── Tab content ── */}
      <div className="space-y-2 pt-1">

        {/* 1. Discover */}
        {activeTab === 'discover' && (
          <>
            <div className="flex items-center gap-2 flex-wrap">
              <label className="text-[11px] shrink-0" style={{ color: Colors.textMuted }}>Events page URL</label>
              <input
                type="url"
                value={eventsPageUrl}
                onChange={e => setEventsPageUrl(e.target.value)}
                placeholder="https://brewery.com/events  (overrides AI search)"
                className="flex-1 text-[11px] rounded border px-2 py-0.5 min-w-0"
                style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface, color: Colors.textDark, fontFamily: 'var(--font-be-vietnam-pro)' }}
              />
            </div>
            {config?.last_synced_at && <p className="text-[10px]" style={{ color: Colors.textMuted }}>Last run: {fmtTs(config.last_synced_at)}</p>}
            <RunButton
              status={status} running={isRunning}
              disabled={!websiteUrl || anyRunning}
              disabledReason={!websiteUrl ? 'No website URL set for this brewery' : undefined}
              label="Discover" runningLabel="Discovering…"
              onClick={() => runStream('discover', '/api/brewery-crawler-discover', {
                breweryId, breweryName, websiteUrl: websiteUrl!,
                ...(eventsPageUrl.trim() ? { eventsPageUrl: eventsPageUrl.trim() } : {}),
              })}
            />
            <LogDrawer lines={logs} running={isRunning} />
          </>
        )}

        {/* 2. Fetch */}
        {activeTab === 'fetch' && (
          <>
            <p className="text-[11px]" style={{ color: Colors.textMuted }}>
              Pull latest events from the configured source into staging.
              {config?.source_type ? <> Source: <span style={{ color: Colors.textDark }}>{config.source_type}</span></> : ''}
            </p>
            {config?.last_fetch_at && <p className="text-[10px]" style={{ color: Colors.textMuted }}>Last run: {fmtTs(config.last_fetch_at)}</p>}
            <RunButton
              status={status} running={isRunning}
              disabled={!hasConfig || anyRunning}
              disabledReason={!hasConfig ? 'Run Discover first' : undefined}
              label="Fetch" runningLabel="Fetching…"
              onClick={() => runStream('fetch', '/api/pipeline/events-fetch', { breweryId })}
            />
            <LogDrawer lines={logs} running={isRunning} />
          </>
        )}

        {/* 3. Shape & Prepare */}
        {activeTab === 'shape' && (
          <>
            <p className="text-[11px]" style={{ color: Colors.textMuted }}>
              Enrich staged events with categories and metadata, or paste events manually below.
            </p>
            {config?.last_enrich_at && <p className="text-[10px]" style={{ color: Colors.textMuted }}>Last run: {fmtTs(config.last_enrich_at)}</p>}
            <RunButton
              status={status} running={isRunning}
              disabled={!hasFetched || anyRunning}
              disabledReason={!hasFetched ? 'Run Fetch first' : undefined}
              label="Shape & Prepare" runningLabel="Shaping…"
              onClick={() => runStream('shape', '/api/pipeline/events-enrich', { breweryId })}
            />
            <LogDrawer lines={logs} running={isRunning} />
            <ManualEventPaste breweryId={breweryId} />
          </>
        )}

        {/* 4. Review */}
        {activeTab === 'review' && (
          <>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px]" style={{ color: Colors.textMuted }}>
                Staged events vs what&apos;s already in the database.
              </p>
              <button type="button" onClick={() => void loadReview()} disabled={reviewLoading}
                className="text-[11px] underline disabled:opacity-40 shrink-0" style={{ color: Colors.primaryDark }}>
                {reviewLoading ? 'Loading…' : 'Reload'}
              </button>
            </div>

            {reviewLoading && (
              <div className="flex items-center gap-2 text-xs" style={{ color: '#666' }}>
                <AdminSpinner className="h-3 w-3" /><span>Loading staged events…</span>
              </div>
            )}

            {!reviewLoading && reviewItems !== null && reviewItems.length === 0 && (
              <p className="text-xs py-2" style={{ color: Colors.textMuted }}>
                No staged events. Run Fetch or paste events in Shape &amp; Prepare first.
              </p>
            )}

            {!reviewLoading && reviewItems !== null && reviewItems.length > 0 && (() => {
              const newCount  = reviewItems.filter(r => !r.isDuplicate).length
              const dupCount  = reviewItems.filter(r =>  r.isDuplicate).length
              return (
                <div className="rounded border overflow-y-auto text-xs font-mono"
                  style={{ borderColor: Colors.dividerLight, backgroundColor: '#1A1A1A', maxHeight: 240, padding: '8px 10px' }}>
                  <div className="mb-1.5" style={{ color: '#888' }}>
                    {newCount} new · {dupCount} already in DB
                  </div>
                  {reviewItems.map((item, i) => (
                    <div key={i} className="my-0.5 flex items-baseline gap-1.5"
                      style={{ color: item.isDuplicate ? '#555' : '#d4d4d4' }}>
                      <span style={{ color: item.isDuplicate ? '#555' : '#4ade80', flexShrink: 0 }}>
                        {item.isDuplicate ? '—' : '✅'}
                      </span>
                      <span style={{ color: '#888', flexShrink: 0 }}>{item.date}</span>
                      {item.start_time && <span style={{ color: '#666', flexShrink: 0 }}>{item.start_time.slice(0, 5)}</span>}
                      <span>{item.title}</span>
                      {item.kind === 'truck' && <span style={{ color: '#60a5fa', flexShrink: 0 }}>🚚</span>}
                      {item.isDuplicate && <span style={{ color: '#555', flexShrink: 0 }}>(duplicate)</span>}
                    </div>
                  ))}
                </div>
              )
            })()}
          </>
        )}

        {/* 5. Approve */}
        {activeTab === 'approve' && (
          <>
            <p className="text-[11px]" style={{ color: Colors.textMuted }}>
              Persist reviewed events to the database. Duplicates are automatically skipped.
            </p>
            {config?.last_persist_at && <p className="text-[10px]" style={{ color: Colors.textMuted }}>Last run: {fmtTs(config.last_persist_at)}</p>}
            <RunButton
              status={status} running={isRunning}
              disabled={!hasEnriched || anyRunning}
              disabledReason={!hasEnriched ? 'Run Shape & Prepare first' : undefined}
              label="Approve & Import" runningLabel="Importing…"
              onClick={() => runStream('approve', '/api/pipeline/events-persist', { breweryId })}
            />
            <LogDrawer lines={logs} running={isRunning} />
          </>
        )}

      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

interface Props {
  breweryId: string
  breweryName: string
  websiteUrl: string | null
  initialEventsConfig: PipelineConfigMeta | null
  initialReleasesConfig?: PipelineConfigMeta | null
}

export function BreweryPipelineControl({ breweryId, breweryName, websiteUrl, initialEventsConfig }: Props) {
  const [eventsConfig, setEventsConfig] = useState(initialEventsConfig)

  return (
    <div className="border rounded-lg p-4" style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}>
      <p className="text-[11px] font-semibold uppercase tracking-widest mb-3" style={{ color: Colors.textMuted }}>
        Events Pipeline
      </p>
      <PipelinePanel
        breweryId={breweryId}
        breweryName={breweryName}
        websiteUrl={websiteUrl}
        config={eventsConfig}
        onConfigRefresh={setEventsConfig}
      />
    </div>
  )
}
