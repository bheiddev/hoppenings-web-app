'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Colors } from '@/lib/colors'
import { AdminButton, AdminSpinner } from '@/components/breweriesEventsAdminButtons'
import { supabase } from '@/lib/supabase'
import type { GoatPatchEvent } from '@/app/api/goat-patch-events/route'

type LogLine = GoatPatchEvent & { id: number }
type RunState = 'idle' | 'running' | 'done' | 'error'

export function GoatPatchEventsControl({
  breweryId,
  locationHint,
}: {
  breweryId: string
  /** The location label as shown on the Goat Patch website, e.g. "Lincoln Center" */
  locationHint: string
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [runState, setRunState] = useState<RunState>('idle')
  const [logs, setLogs] = useState<LogLine[]>([])
  const [added, setAdded] = useState(0)
  const [skipped, setSkipped] = useState(0)
  const logContainerRef = useRef<HTMLDivElement>(null)
  const nextId = useRef(0)

  function addLog(event: GoatPatchEvent) {
    setLogs(prev => [...prev, { ...event, id: nextId.current++ }])
    setTimeout(() => {
      const el = logContainerRef.current
      if (el) el.scrollTop = el.scrollHeight
    }, 50)
  }

  async function handleRun() {
    setRunState('running')
    setLogs([])
    setAdded(0)
    setSkipped(0)

    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.access_token) {
      addLog({ type: 'error', message: 'Not authenticated. Please sign in and try again.' })
      setRunState('error')
      return
    }

    try {
      const res = await fetch('/api/goat-patch-events', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ breweryId, locationHint }),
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
            const event = JSON.parse(line.slice(6)) as GoatPatchEvent
            addLog(event)
            if (event.type === 'done') {
              setAdded(event.added)
              setSkipped(event.skipped)
              setRunState('done')
              if (event.added > 0) router.refresh()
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
    setAdded(0)
    setSkipped(0)
  }

  return (
    <div
      className="border rounded-lg p-4 space-y-3"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-xl space-y-1">
          <h3
            className="text-lg font-semibold"
            style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            Sync Goat Patch Events
          </h3>
          <p className="text-sm leading-relaxed" style={{ color: Colors.textSecondary }}>
            Scrapes{' '}
            <a
              href="https://www.goatpatchbrewing.com/events-food-trucks"
              target="_blank"
              rel="noreferrer"
              className="underline hover:opacity-80"
              style={{ color: Colors.primary }}
            >
              goatpatchbrewing.com/events-food-trucks
            </a>{' '}
            and inserts upcoming events for the{' '}
            <strong style={{ color: Colors.textDark }}>{locationHint}</strong> location.
            Existing events are skipped.
          </p>
        </div>
        <button
          onClick={() => setOpen(o => !o)}
          className="text-sm underline shrink-0"
          style={{ color: Colors.primary }}
        >
          {open ? 'Hide' : 'Sync events'}
        </button>
      </div>

      {open && (
        <>
          <div
            className="flex flex-wrap items-center gap-3 pt-1 pb-3 border-t"
            style={{ borderColor: Colors.dividerLight }}
          >
            <AdminButton
              variant="add"
              loading={runState === 'running'}
              disabled={runState === 'running'}
              onClick={handleRun}
            >
              {runState === 'running' ? 'Syncing…' : runState === 'done' ? 'Sync again' : 'Sync now'}
            </AdminButton>

            {runState !== 'idle' && (
              <AdminButton variant="cancel" onClick={handleClose}>
                {runState === 'running' ? 'Cancel' : 'Clear'}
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
                maxHeight: 280,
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
                <div className="mt-2 font-semibold" style={{ color: '#4ade80' }}>
                  ✓ Done — {added} added, {skipped} skipped
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function LogLine({ event }: { event: GoatPatchEvent }) {
  if (event.type === 'event_added') {
    return (
      <div style={{ color: '#4ade80' }} className="my-0.5">
        ✅ {event.date} — {event.title}
      </div>
    )
  }

  if (event.type === 'event_skipped') {
    return (
      <div style={{ color: '#888' }} className="my-0.5">
        — {event.date} — {event.title} ({event.reason})
      </div>
    )
  }

  if (event.type === 'done') return null

  if (event.type === 'error') {
    return (
      <div style={{ color: '#f87171' }} className="my-0.5">
        ❌ {event.message}
      </div>
    )
  }

  const level = event.level ?? 'normal'
  const color =
    level === 'muted' ? '#888' :
    level === 'success' ? '#4ade80' :
    level === 'error' ? '#f87171' :
    '#d4d4d4'

  return <div style={{ color }} className="leading-5">{event.text}</div>
}
