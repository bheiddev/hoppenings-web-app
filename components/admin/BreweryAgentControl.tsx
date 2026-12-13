'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Colors } from '@/lib/colors'
import { AdminButton, AdminSpinner } from '@/components/breweriesEventsAdminButtons'
import { supabase } from '@/lib/supabase'
import type { AgentLogEvent } from '@/lib/breweryAgent'

type LogLine = AgentLogEvent & { id: number }

type RunState = 'idle' | 'running' | 'done' | 'error'

const LIMIT_OPTIONS = [1, 3, 5, 10, 20]

export function BreweryAgentControl({ regionLabel }: { regionLabel: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [limit, setLimit] = useState(1)
  const [placeIdsText, setPlaceIdsText] = useState('')
  const [runState, setRunState] = useState<RunState>('idle')
  const [logs, setLogs] = useState<LogLine[]>([])
  const [addedCount, setAddedCount] = useState(0)
  const [addedNames, setAddedNames] = useState<string[]>([])
  const logContainerRef = useRef<HTMLDivElement>(null)
  const logBottomRef = useRef<HTMLDivElement>(null)
  const nextId = useRef(0)

  function addLog(event: AgentLogEvent) {
    setLogs(prev => [...prev, { ...event, id: nextId.current++ }])
    // Scroll to bottom on next tick
    setTimeout(() => {
      const el = logContainerRef.current
      if (el) el.scrollTop = el.scrollHeight
    }, 50)
  }

  async function handleRun() {
    setRunState('running')
    setLogs([])
    setAddedCount(0)
    setAddedNames([])

    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.access_token) {
      addLog({ type: 'error', message: 'Not authenticated. Please sign in and try again.' })
      setRunState('error')
      return
    }

    try {
      const res = await fetch('/api/brewery-agent', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          region: regionLabel,
          limit,
          placeIds: placeIdsText.trim()
            ? placeIdsText.split(/[\n,]+/).map(s => s.trim()).filter(Boolean)
            : undefined,
        }),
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
            const event = JSON.parse(line.slice(6)) as AgentLogEvent
            addLog(event)
            if (event.type === 'done') {
              setAddedCount(event.added)
              setAddedNames(event.names ?? [])
              setRunState('done')
              if (event.added > 0) {
                // Refresh the page so new breweries appear
                router.refresh()
              }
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

  function handleClose() {
    setOpen(false)
    setLogs([])
    setRunState('idle')
    setAddedCount(0)
    setAddedNames([])
  }

  return (
    <div
      className="border rounded-lg p-4 space-y-3"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
    >
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-xl space-y-1">
          <h3
            className="text-lg font-semibold"
            style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            AI Brewery Finder
          </h3>
          <p className="text-sm leading-relaxed" style={{ color: Colors.textSecondary }}>
            Searches Google Maps for open craft breweries in{' '}
            <strong style={{ color: Colors.textDark }}>{regionLabel}</strong>, generates stylized
            images, and adds them with hours and location details.
          </p>
        </div>
        <button
          onClick={() => setOpen(o => !o)}
          className="text-sm underline shrink-0"
          style={{ color: Colors.primary }}
        >
          {open ? 'Hide' : 'Configure & run'}
        </button>
      </div>

      {open && (
        <>
          {/* Controls */}
          <div
            className="flex flex-col gap-4 pt-1 pb-3 border-t"
            style={{ borderColor: Colors.dividerLight }}
          >
            {/* Place IDs textarea */}
            <div className="space-y-1">
              <label className="text-sm font-medium" style={{ color: Colors.textPrimary }}>
                Google Place IDs{' '}
                <span className="font-normal" style={{ color: Colors.textSecondary }}>
                  — optional. Paste one per line to skip search and process specific breweries.
                </span>
              </label>
              <textarea
                value={placeIdsText}
                onChange={e => setPlaceIdsText(e.target.value)}
                disabled={runState === 'running'}
                placeholder={'ChIJYWO6GxB5bIcR0C3amGQv8ZI\nChIJ-7H-hOB4bIcRK66PVgt580c\n…'}
                rows={4}
                className="w-full text-xs font-mono rounded border px-2 py-1.5 resize-y"
                style={{ borderColor: Colors.border, color: Colors.textPrimary, backgroundColor: Colors.surface }}
              />
              {placeIdsText.trim() && (
                <p className="text-xs" style={{ color: Colors.textSecondary }}>
                  {placeIdsText.split(/[\n,]+/).map(s => s.trim()).filter(Boolean).length} Place ID(s) — search will be skipped
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2">
                <label
                  className="text-sm font-medium shrink-0"
                  style={{ color: Colors.textPrimary }}
                >
                  Add up to
                </label>
                <select
                  value={limit}
                  onChange={e => setLimit(Number(e.target.value))}
                  disabled={runState === 'running'}
                  className="text-sm rounded border px-2 py-1"
                  style={{ borderColor: Colors.border, color: Colors.textPrimary }}
                >
                  {LIMIT_OPTIONS.map(n => (
                    <option key={n} value={n}>
                      {n} {n === 1 ? 'brewery' : 'breweries'}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-2">
                <AdminButton
                  variant="add"
                  loading={runState === 'running'}
                  disabled={runState === 'running'}
                  onClick={handleRun}
                >
                  {runState === 'running' ? 'Running…' : runState === 'done' ? 'Run again' : 'Run agent'}
                </AdminButton>

                {runState !== 'idle' && (
                  <AdminButton variant="cancel" onClick={handleClose}>
                    {runState === 'running' ? 'Cancel' : 'Clear'}
                  </AdminButton>
                )}
              </div>
            </div>
          </div>

          {/* Log output */}
          {logs.length > 0 && (
            <div
              ref={logContainerRef}
              className="rounded border overflow-y-auto text-xs font-mono"
              style={{
                borderColor: Colors.dividerLight,
                backgroundColor: '#1A1A1A',
                maxHeight: 320,
                padding: '10px 12px',
              }}
            >
              {logs.map(line => (
                <LogLine key={line.id} event={line} />
              ))}

              {runState === 'running' && (
                <div className="flex items-center gap-2 mt-1" style={{ color: '#888' }}>
                  <AdminSpinner className="h-3 w-3" />
                  <span>working…</span>
                </div>
              )}

              {runState === 'done' && (
                <div className="mt-2 space-y-1">
                  <div className="font-semibold" style={{ color: '#4ade80' }}>
                    ✓ Done — {addedCount} {addedCount === 1 ? 'brewery' : 'breweries'} added to {regionLabel}
                  </div>
                  {addedNames.map((name, i) => (
                    <div key={i} className="text-xs pl-3" style={{ color: '#4ade80' }}>
                      {i + 1}. {name}
                    </div>
                  ))}
                </div>
              )}

              <div ref={logBottomRef} />
            </div>
          )}
        </>
      )}
    </div>
  )
}

function LogLine({ event }: { event: AgentLogEvent }) {
  if (event.type === 'brewery_added') {
    return (
      <div style={{ color: '#4ade80' }} className="my-1">
        ✅ [{event.count}/{event.limit}] {event.name} — {event.location}
      </div>
    )
  }

  if (event.type === 'done') {
    return null // rendered separately below the log
  }

  if (event.type === 'error') {
    return (
      <div style={{ color: '#f87171' }} className="my-1">
        ❌ {event.message}
      </div>
    )
  }

  // type === 'text'
  const level = event.level ?? 'normal'
  const color =
    level === 'muted' ? '#888' :
    level === 'success' ? '#4ade80' :
    level === 'error' ? '#f87171' :
    level === 'accent' ? '#c084fc' :
    '#d4d4d4'

  return (
    <div style={{ color }} className="leading-5">
      {event.text}
    </div>
  )
}
