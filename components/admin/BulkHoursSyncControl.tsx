'use client'

import { useRef, useState } from 'react'
import { Colors } from '@/lib/colors'
import { AdminButton, AdminSpinner } from '@/components/breweriesEventsAdminButtons'
import { supabase } from '@/lib/supabase'
import type { SyncEvent } from '@/lib/crawlerTypes'

type LogLine = SyncEvent & { id: number }
type RunState = 'idle' | 'running' | 'done' | 'error'

export function BulkHoursSyncControl({ regionLabel }: { regionLabel: string }) {
  const [runState, setRunState] = useState<RunState>('idle')
  const [logs, setLogs] = useState<LogLine[]>([])
  const [summary, setSummary] = useState<{ synced: number; failed: number } | null>(null)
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
    setSummary(null)

    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.access_token) {
      addLog({ type: 'error', message: 'Not authenticated. Please sign in.' })
      setRunState('error')
      return
    }

    try {
      const res = await fetch('/api/bulk-sync-hours', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ regionLabel }),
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
            if (event.type === 'done') {
              setSummary({ synced: event.eventsAdded, failed: event.skipped })
              setRunState('done')
            } else if (event.type === 'error') {
              setRunState('error')
              addLog(event)
            } else {
              addLog(event)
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

  function handleClear() {
    setLogs([])
    setSummary(null)
    setRunState('idle')
  }

  return (
    <div
      className="border rounded-lg p-4 space-y-3"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
    >
      <div className="space-y-1">
        <h3
          className="text-lg font-semibold"
          style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
        >
          Sync all hours
        </h3>
        <p className="text-sm leading-relaxed" style={{ color: Colors.textSecondary }}>
          Pulls Google Places hours for every brewery in{' '}
          <strong style={{ color: Colors.textDark }}>{regionLabel}</strong> and saves them to the DB.
        </p>
      </div>

      <div
        className="flex flex-wrap items-center gap-2 pt-1 border-t"
        style={{ borderColor: Colors.dividerLight }}
      >
        <AdminButton
          variant="add"
          loading={runState === 'running'}
          disabled={runState === 'running'}
          onClick={handleRun}
        >
          {runState === 'running' ? 'Syncing…' : runState === 'done' ? 'Re-sync all' : 'Sync all hours'}
        </AdminButton>
        {runState !== 'idle' && (
          <AdminButton variant="cancel" onClick={handleClear}>
            Clear
          </AdminButton>
        )}
      </div>

      {logs.length > 0 && (
        <div
          ref={logContainerRef}
          className="rounded border overflow-y-auto text-xs font-mono"
          style={{
            borderColor: Colors.dividerLight,
            backgroundColor: '#1A1A1A',
            maxHeight: 240,
            padding: '10px 12px',
          }}
        >
          {logs.map(line => {
            if (line.type === 'text') {
              const color =
                line.level === 'muted' ? '#888' :
                line.level === 'success' ? '#4ade80' :
                line.level === 'error' ? '#f87171' :
                '#d4d4d4'
              return <div key={line.id} style={{ color }} className="leading-5">{line.text}</div>
            }
            if (line.type === 'error') {
              return <div key={line.id} style={{ color: '#f87171' }} className="my-0.5">❌ {line.message}</div>
            }
            return null
          })}
          {runState === 'running' && (
            <div className="flex items-center gap-2 mt-1" style={{ color: '#888' }}>
              <AdminSpinner className="h-3 w-3" />
              <span>working…</span>
            </div>
          )}
        </div>
      )}

      {summary && runState === 'done' && (
        <p className="text-xs font-semibold" style={{ color: summary.synced > 0 ? Colors.success : Colors.textSecondary }}>
          ✓ {summary.synced} brewery{summary.synced !== 1 ? 's' : ''} synced
          {summary.failed > 0 ? `, ${summary.failed} failed` : ''}
        </p>
      )}
    </div>
  )
}
