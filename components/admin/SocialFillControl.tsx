'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Colors } from '@/lib/colors'
import { AdminButton, AdminSpinner } from '@/components/breweriesEventsAdminButtons'
import { supabase } from '@/lib/supabase'
import type { SocialFillEvent } from '@/app/api/brewery-social-fill/route'

type LogLine = SocialFillEvent & { id: number }
type RunState = 'idle' | 'running' | 'done' | 'error'

export function SocialFillControl({ regionLabel }: { regionLabel: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [runState, setRunState] = useState<RunState>('idle')
  const [logs, setLogs] = useState<LogLine[]>([])
  const [updatedCount, setUpdatedCount] = useState(0)
  const logContainerRef = useRef<HTMLDivElement>(null)
  const nextId = useRef(0)

  function addLog(event: SocialFillEvent) {
    setLogs(prev => [...prev, { ...event, id: nextId.current++ }])
    setTimeout(() => {
      const el = logContainerRef.current
      if (el) el.scrollTop = el.scrollHeight
    }, 50)
  }

  async function handleRun() {
    setRunState('running')
    setLogs([])
    setUpdatedCount(0)

    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.access_token) {
      addLog({ type: 'error', message: 'Not authenticated. Please sign in and try again.' })
      setRunState('error')
      return
    }

    try {
      const res = await fetch('/api/brewery-social-fill', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ region: regionLabel }),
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
            const event = JSON.parse(line.slice(6)) as SocialFillEvent
            addLog(event)
            if (event.type === 'done') {
              setUpdatedCount(event.updated)
              setRunState('done')
              if (event.updated > 0) router.refresh()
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
    setUpdatedCount(0)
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
            Fill Website &amp; Instagram
          </h3>
          <p className="text-sm leading-relaxed" style={{ color: Colors.textSecondary }}>
            Finds breweries in{' '}
            <strong style={{ color: Colors.textDark }}>{regionLabel}</strong> with missing website
            or Instagram, looks them up on Google Maps, and fills in the blanks.
          </p>
        </div>
        <button
          onClick={() => setOpen(o => !o)}
          className="text-sm underline shrink-0"
          style={{ color: Colors.primary }}
        >
          {open ? 'Hide' : 'Run'}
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
              {runState === 'running' ? 'Running…' : runState === 'done' ? 'Run again' : 'Fill missing'}
            </AdminButton>

            {runState !== 'idle' && (
              <AdminButton variant="cancel" onClick={handleClose}>
                {runState === 'running' ? 'Cancel' : 'Clear'}
              </AdminButton>
            )}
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
                <div className="mt-2 font-semibold" style={{ color: '#4ade80' }}>
                  ✓ Done — {updatedCount} {updatedCount === 1 ? 'brewery' : 'breweries'} updated
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function LogLine({ event }: { event: SocialFillEvent }) {
  if (event.type === 'brewery_updated') {
    return (
      <div style={{ color: '#4ade80' }} className="my-1">
        ✅ {event.name}
        {event.website ? ` — website: ${event.website}` : ''}
        {event.instagram ? ` — ig: ${event.instagram}` : ''}
      </div>
    )
  }

  if (event.type === 'done') return null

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
    '#d4d4d4'

  return (
    <div style={{ color }} className="leading-5">
      {event.text}
    </div>
  )
}
