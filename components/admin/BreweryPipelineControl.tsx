'use client'

import { useRef, useState, useCallback } from 'react'
import { Colors } from '@/lib/colors'
import { AdminButton, AdminSpinner } from '@/components/breweriesEventsAdminButtons'
import { supabase } from '@/lib/supabase'
import type { SyncEvent } from '@/lib/crawlerTypes'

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
}

interface Props {
  breweryId: string
  breweryName: string
  websiteUrl: string | null
  initialEventsConfig: PipelineConfigMeta | null
  initialReleasesConfig: PipelineConfigMeta | null
}

type StageId = 'discover' | 'fetch' | 'enrich' | 'persist'
type StageStatus = 'idle' | 'running' | 'success' | 'error'
type LogLine = SyncEvent & { id: number }

type ConfigFound = {
  type: 'config_found'
  config: unknown
  eventsFound?: number
  beersFound?: number
  sampleTitles?: string[]
  sampleBeers?: { name: string }[]
  notes?: string
}
type DiscoveryFailed = { type: 'discovery_failed'; reason: string; suggestion?: string }
type StreamEvent = SyncEvent | ConfigFound | DiscoveryFailed

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fmtTs(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

function StatusDot({ status }: { status: StageStatus }) {
  if (status === 'running') return <AdminSpinner className="h-3 w-3 shrink-0" />
  if (status === 'success') return <span style={{ color: '#4ade80', fontSize: 10 }}>●</span>
  if (status === 'error') return <span style={{ color: '#f87171', fontSize: 10 }}>●</span>
  return <span style={{ color: Colors.dividerLight, fontSize: 10 }}>●</span>
}

// ---------------------------------------------------------------------------
// Stage node
// ---------------------------------------------------------------------------

function StageNode({
  label,
  num,
  status,
  lastAt,
  disabled,
  disabledReason,
  onRun,
}: {
  label: string
  num: number
  status: StageStatus
  lastAt: string | null
  disabled: boolean
  disabledReason?: string
  onRun: () => void
}) {
  return (
    <div
      className="flex flex-col gap-1 min-w-[80px]"
      title={disabled && disabledReason ? disabledReason : undefined}
    >
      <div className="flex items-center gap-1.5">
        <span
          className="text-[10px] font-bold uppercase tracking-widest"
          style={{ color: Colors.textMuted }}
        >
          {num}
        </span>
        <StatusDot status={status} />
        <span
          className="text-xs font-semibold"
          style={{ color: disabled ? Colors.textMuted : Colors.textDark }}
        >
          {label}
        </span>
      </div>
      {lastAt && (
        <span className="text-[10px]" style={{ color: Colors.textMuted }}>
          {fmtTs(lastAt)}
        </span>
      )}
      <button
        type="button"
        disabled={disabled || status === 'running'}
        onClick={onRun}
        className="text-[11px] px-2 py-0.5 rounded font-semibold transition-opacity disabled:opacity-40"
        style={{
          backgroundColor: status === 'success' ? 'transparent' : Colors.primaryDark,
          color: status === 'success' ? Colors.primaryDark : Colors.onPrimary,
          border: status === 'success' ? `1px solid ${Colors.primaryDark}` : 'none',
        }}
      >
        {status === 'running' ? '…' : status === 'success' ? 'Re-run' : 'Run'}
      </button>
    </div>
  )
}

function Arrow() {
  return (
    <span className="text-sm self-center pt-4" style={{ color: Colors.dividerLight }}>→</span>
  )
}

// ---------------------------------------------------------------------------
// Log drawer
// ---------------------------------------------------------------------------

function LogDrawer({ lines, running }: { lines: LogLine[]; running: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  if (lines.length === 0 && !running) return null
  return (
    <div
      ref={ref}
      className="rounded border overflow-y-auto text-xs font-mono mt-2"
      style={{ borderColor: Colors.dividerLight, backgroundColor: '#1A1A1A', maxHeight: 200, padding: '8px 10px' }}
    >
      {lines.map(line => <LogLineEl key={line.id} event={line} />)}
      {running && (
        <div className="flex items-center gap-2 mt-1" style={{ color: '#888' }}>
          <AdminSpinner className="h-3 w-3" /><span>working…</span>
        </div>
      )}
    </div>
  )
}

function LogLineEl({ event }: { event: LogLine }) {
  if (event.type === 'event_added') return <div style={{ color: '#4ade80' }} className="my-0.5">✅ {event.date} — {event.title}</div>
  if (event.type === 'event_skipped') return <div style={{ color: '#888' }} className="my-0.5">— {event.date} — {event.title} ({event.reason})</div>
  if (event.type === 'truck_added') return <div style={{ color: '#60a5fa' }} className="my-0.5">🚚 {event.date} — {event.name}</div>
  if (event.type === 'truck_skipped') return <div style={{ color: '#888' }} className="my-0.5">— {event.date} — {event.name} ({event.reason})</div>
  if (event.type === 'done') return null
  if (event.type === 'error') return <div style={{ color: '#f87171' }} className="my-0.5">❌ {event.message}</div>
  if (event.type === 'text') {
    const color = event.level === 'muted' ? '#888' : event.level === 'success' ? '#4ade80' : event.level === 'error' ? '#f87171' : '#d4d4d4'
    return <div style={{ color }} className="leading-5">{event.text}</div>
  }
  return null
}

// ---------------------------------------------------------------------------
// Pipeline row (events or releases)
// ---------------------------------------------------------------------------

function PipelineRow({
  label,
  breweryId,
  breweryName,
  websiteUrl,
  configType,
  config,
  onConfigRefresh,
  discoverRoute,
  fetchRoute,
  enrichRoute,
  persistRoute,
  releasesNotImplemented,
}: {
  label: string
  breweryId: string
  breweryName: string
  websiteUrl: string | null
  configType: 'events' | 'releases'
  config: PipelineConfigMeta | null
  onConfigRefresh: (cfg: PipelineConfigMeta | null) => void
  discoverRoute: string
  fetchRoute: string
  enrichRoute: string
  persistRoute: string
  releasesNotImplemented?: boolean
}) {
  const [stageStatus, setStageStatus] = useState<Record<StageId, StageStatus>>({
    discover: 'idle', fetch: 'idle', enrich: 'idle', persist: 'idle',
  })
  const [logs, setLogs] = useState<LogLine[]>([])
  const [runningStage, setRunningStage] = useState<StageId | null>(null)
  const [discoveredConfig, setDiscoveredConfig] = useState<unknown | null>(null)
  const [eventsPageUrl, setEventsPageUrl] = useState('')
  const nextId = useRef(0)

  const addLog = useCallback((event: SyncEvent) => {
    setLogs(prev => [...prev, { ...event, id: nextId.current++ }])
  }, [])

  async function getToken(): Promise<string | null> {
    const { data: { session } } = await supabase.auth.getSession()
    return session?.access_token ?? null
  }

  async function refreshConfig() {
    const token = await getToken()
    if (!token) return
    const res = await fetch(`/api/brewery-crawler-configs?breweryId=${breweryId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!res.ok) return
    const json = await res.json() as { events: PipelineConfigMeta | null; releases: PipelineConfigMeta | null }
    onConfigRefresh(configType === 'events' ? json.events : json.releases)
  }

  async function runStream(stage: StageId, url: string, body: Record<string, unknown>) {
    const token = await getToken()
    if (!token) { setStageStatus(s => ({ ...s, [stage]: 'error' })); return }

    setLogs([])
    setRunningStage(stage)
    setStageStatus(s => ({ ...s, [stage]: 'running' }))

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      })

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
        addLog({ type: 'error', message: err.error ?? `HTTP ${res.status}` })
        setStageStatus(s => ({ ...s, [stage]: 'error' }))
        setRunningStage(null)
        return
      }

      const reader = res.body!.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      // Tri-state: null = not yet determined, true = success, false = failed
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
              setDiscoveredConfig(event.config)
              autoSave(event.config)
              terminalResult = true
            } else if (event.type === 'discovery_failed') {
              addLog({ type: 'error', message: event.reason })
              terminalResult = false
            } else if (event.type === 'done') {
              // For non-discover stages, done = success
              if (terminalResult === null) terminalResult = true
            } else if (event.type === 'error') {
              addLog(event)
              terminalResult = false
            } else {
              addLog(event as SyncEvent)
            }
          } catch { /* malformed */ }
        }
      }

      if (terminalResult === true) {
        setStageStatus(s => ({ ...s, [stage]: 'success' }))
        await refreshConfig()
      } else {
        // false = explicit failure, null = stream ended without terminal event (timeout/disconnect)
        setStageStatus(s => ({ ...s, [stage]: 'error' }))
        if (terminalResult === null) {
          addLog({ type: 'error', message: 'Stream ended without a result — the request may have timed out.' })
        }
      }
    } catch (err) {
      addLog({ type: 'error', message: String(err) })
      setStageStatus(s => ({ ...s, [stage]: 'error' }))
    } finally {
      setRunningStage(null)
    }
  }

  async function autoSave(config: unknown) {
    const token = await getToken()
    if (!token) return
    await fetch('/api/brewery-crawler-configs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ breweryId, configType, config }),
    })
  }

  const anyRunning = runningStage !== null
  const hasConfig = Boolean(config)
  const hasFetched = Boolean(config?.last_fetch_at)
  const hasEnriched = Boolean(config?.last_enrich_at)
  void discoveredConfig // used via autoSave side-effect

  return (
    <div className="space-y-1">
      <p className="text-[11px] font-semibold uppercase tracking-widest" style={{ color: Colors.textMuted }}>
        {label}
      </p>
      {configType === 'events' && (
        <div className="flex items-center gap-2 mb-1">
          <label className="text-[11px] shrink-0" style={{ color: Colors.textMuted }}>
            Events page URL
          </label>
          <input
            type="url"
            value={eventsPageUrl}
            onChange={e => setEventsPageUrl(e.target.value)}
            placeholder="https://brewery.com/events  (overrides AI discovery)"
            className="flex-1 text-[11px] rounded border px-2 py-0.5 min-w-0"
            style={{
              borderColor: Colors.dividerLight,
              backgroundColor: Colors.surface,
              color: Colors.textDark,
              fontFamily: 'var(--font-be-vietnam-pro)',
            }}
          />
        </div>
      )}
      <div className="flex flex-wrap items-start gap-2">
        <StageNode
          num={1} label="Discover"
          status={stageStatus.discover}
          lastAt={config?.last_synced_at ?? null}
          disabled={!websiteUrl || anyRunning}
          disabledReason={!websiteUrl ? 'No website URL set for this brewery' : undefined}
          onRun={() => runStream('discover', discoverRoute, {
            breweryId,
            breweryName,
            websiteUrl: websiteUrl!,
            ...(eventsPageUrl.trim() ? { eventsPageUrl: eventsPageUrl.trim() } : {}),
          })}
        />
        <Arrow />
        <StageNode
          num={2} label="Fetch"
          status={stageStatus.fetch}
          lastAt={config?.last_fetch_at ?? null}
          disabled={!hasConfig || anyRunning || Boolean(releasesNotImplemented)}
          disabledReason={!hasConfig ? 'Run Discover first' : releasesNotImplemented ? 'Coming soon' : undefined}
          onRun={() => runStream('fetch', fetchRoute, { breweryId })}
        />
        <Arrow />
        <StageNode
          num={3} label="Enrich"
          status={stageStatus.enrich}
          lastAt={config?.last_enrich_at ?? null}
          disabled={!hasFetched || anyRunning || Boolean(releasesNotImplemented)}
          disabledReason={!hasFetched ? 'Run Fetch first' : releasesNotImplemented ? 'Coming soon' : undefined}
          onRun={() => runStream('enrich', enrichRoute, { breweryId })}
        />
        <Arrow />
        <StageNode
          num={4} label="Persist"
          status={stageStatus.persist}
          lastAt={config?.last_persist_at ?? null}
          disabled={!hasEnriched || anyRunning || Boolean(releasesNotImplemented)}
          disabledReason={!hasEnriched ? 'Run Enrich first' : releasesNotImplemented ? 'Coming soon' : undefined}
          onRun={() => runStream('persist', persistRoute, { breweryId })}
        />
      </div>
      <LogDrawer lines={logs} running={anyRunning} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export function BreweryPipelineControl({
  breweryId,
  breweryName,
  websiteUrl,
  initialEventsConfig,
  initialReleasesConfig,
}: Props) {
  const [eventsConfig, setEventsConfig] = useState(initialEventsConfig)
  const [releasesConfig, setReleasesConfig] = useState(initialReleasesConfig)

  return (
    <div
      className="border rounded-lg p-4 space-y-4"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
    >
      <PipelineRow
        label="Events Pipeline"
        breweryId={breweryId}
        breweryName={breweryName}
        websiteUrl={websiteUrl}
        configType="events"
        config={eventsConfig}
        onConfigRefresh={setEventsConfig}
        discoverRoute="/api/brewery-crawler-discover"
        fetchRoute="/api/pipeline/events-fetch"
        enrichRoute="/api/pipeline/events-enrich"
        persistRoute="/api/pipeline/events-persist"
      />
      <div className="border-t" style={{ borderColor: Colors.dividerLight }} />
      <PipelineRow
        label="Releases Pipeline"
        breweryId={breweryId}
        breweryName={breweryName}
        websiteUrl={websiteUrl}
        configType="releases"
        config={releasesConfig}
        onConfigRefresh={setReleasesConfig}
        discoverRoute="/api/brewery-releases-discover"
        fetchRoute="/api/pipeline/releases-fetch"
        enrichRoute="/api/pipeline/releases-enrich"
        persistRoute="/api/pipeline/releases-persist"
        releasesNotImplemented
      />
    </div>
  )
}
