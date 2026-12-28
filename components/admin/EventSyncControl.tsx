'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Colors } from '@/lib/colors'
import { AdminButton, AdminSpinner } from '@/components/breweriesEventsAdminButtons'
import { supabase } from '@/lib/supabase'
import type { SyncEvent, SourceConfig } from '@/lib/crawlerTypes'

type LogLine = SyncEvent & { id: number }
type RunState = 'idle' | 'running' | 'done' | 'error'

interface EventSyncControlProps {
  breweryId: string
  config: SourceConfig
  title: string
  description: string
}

export function EventSyncControl({ breweryId, config, title, description }: EventSyncControlProps) {
  const router = useRouter()
  const [runState, setRunState] = useState<RunState>('idle')
  const [removing, setRemoving] = useState(false)
  const [logs, setLogs] = useState<LogLine[]>([])
  const [eventsAdded, setEventsAdded] = useState(0)
  const [trucksAdded, setTrucksAdded] = useState(0)
  const [skipped, setSkipped] = useState(0)
  const logContainerRef = useRef<HTMLDivElement>(null)
  const nextId = useRef(0)

  function addLog(event: SyncEvent) {
    setLogs(prev => [...prev, { ...event, id: nextId.current++ }])
    setTimeout(() => {
      const el = logContainerRef.current
      if (el) el.scrollTop = el.scrollHeight
    }, 50)
  }

  async function handleRun() {
    setRunState('running')
    setLogs([])
    setEventsAdded(0)
    setTrucksAdded(0)
    setSkipped(0)

    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.access_token) {
      addLog({ type: 'error', message: 'Not authenticated. Please sign in and try again.' })
      setRunState('error')
      return
    }

    try {
      const res = await fetch('/api/brewery-events-sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ breweryId, config }),
      })

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
        addLog({ type: 'error', message: err.error ?? `HTTP ${res.status}` })
        setRunState('error')
        return
      }

      const reader = res.body!.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const event = JSON.parse(line.slice(6)) as SyncEvent
            addLog(event)
            if (event.type === 'done') {
              setEventsAdded(event.eventsAdded)
              setTrucksAdded(event.trucksAdded)
              setSkipped(event.skipped)
              setRunState('done')
              if (event.eventsAdded > 0 || event.trucksAdded > 0) router.refresh()
            } else if (event.type === 'error') {
              setRunState('error')
            }
          } catch { /* malformed line */ }
        }
      }

      if (runState === 'running') setRunState('done')
    } catch (err) {
      addLog({ type: 'error', message: String(err) })
      setRunState('error')
    }
  }

  async function handleRemove() {
    if (!confirm(`Remove crawler for "${title}"? This cannot be undone.`)) return
    setRemoving(true)
    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.access_token) { setRemoving(false); return }
    const res = await fetch(
      `/api/brewery-crawler-configs?breweryId=${encodeURIComponent(breweryId)}&configType=events`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${session.access_token}` } }
    )
    setRemoving(false)
    if (res.ok) router.refresh()
  }

  function handleClear() {
    setLogs([])
    setRunState('idle')
    setEventsAdded(0)
    setTrucksAdded(0)
    setSkipped(0)
  }

  return (
    <div
      className="border rounded-lg p-4 space-y-3"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
    >
      <div className="space-y-1">
        <h3
          className="text-base font-semibold"
          style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
        >
          {title}
        </h3>
        <p className="text-sm leading-relaxed" style={{ color: Colors.textSecondary }}>
          {description}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1 border-t" style={{ borderColor: Colors.dividerLight }}>
        <AdminButton
          variant="add"
          loading={runState === 'running'}
          disabled={runState === 'running'}
          onClick={handleRun}
        >
          {runState === 'running' ? 'Syncing…' : runState === 'done' ? 'Sync again' : 'Sync now'}
        </AdminButton>

        {runState !== 'idle' && (
          <AdminButton variant="cancel" onClick={handleClear}>
            Clear
          </AdminButton>
        )}

        <AdminButton variant="cancel" loading={removing} disabled={removing || runState === 'running'} onClick={() => void handleRemove()}>
          {removing ? 'Removing…' : 'Remove crawler'}
        </AdminButton>
      </div>

      {logs.length > 0 && (
        <div
          ref={logContainerRef}
          className="rounded border overflow-y-auto text-xs font-mono"
          style={{
            borderColor: Colors.dividerLight,
            backgroundColor: '#1A1A1A',
            maxHeight: 280,
            padding: '10px 12px',
          }}
        >
          {logs.map(line => (
            <SyncLogLine key={line.id} event={line} />
          ))}

          {runState === 'running' && (
            <div className="flex items-center gap-2 mt-1" style={{ color: '#888' }}>
              <AdminSpinner className="h-3 w-3" />
              <span>working…</span>
            </div>
          )}

          {runState === 'done' && (
            <div className="mt-2 font-semibold" style={{ color: '#4ade80' }}>
              ✓ Done — {eventsAdded} event{eventsAdded !== 1 ? 's' : ''} added
              {trucksAdded > 0 ? `, ${trucksAdded} truck${trucksAdded !== 1 ? 's' : ''} added` : ''}
              {skipped > 0 ? `, ${skipped} skipped` : ''}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function SyncLogLine({ event }: { event: SyncEvent }) {
  if (event.type === 'event_added') {
    return <div style={{ color: '#4ade80' }} className="my-0.5">✅ {event.date} — {event.title}</div>
  }
  if (event.type === 'event_skipped') {
    return <div style={{ color: '#888' }} className="my-0.5">— {event.date} — {event.title} ({event.reason})</div>
  }
  if (event.type === 'truck_added') {
    return <div style={{ color: '#60a5fa' }} className="my-0.5">🚚 {event.date} — {event.name}</div>
  }
  if (event.type === 'truck_skipped') {
    return <div style={{ color: '#888' }} className="my-0.5">— {event.date} — {event.name} ({event.reason})</div>
  }
  if (event.type === 'done') return null
  if (event.type === 'error') {
    return <div style={{ color: '#f87171' }} className="my-0.5">❌ {event.message}</div>
  }
  const color =
    event.level === 'muted' ? '#888' :
    event.level === 'success' ? '#4ade80' :
    event.level === 'error' ? '#f87171' :
    '#d4d4d4'
  return <div style={{ color }} className="leading-5">{event.text}</div>
}
