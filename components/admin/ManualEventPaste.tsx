'use client'

import { useRef, useState, useCallback } from 'react'
import { Colors } from '@/lib/colors'
import { AdminSpinner } from '@/components/breweriesEventsAdminButtons'
import { supabase } from '@/lib/supabase'
import type { SyncEvent } from '@/lib/crawlerTypes'

type LogLine = SyncEvent & { id: number }

function LogLineEl({ event }: { event: LogLine }) {
  if (event.type === 'event_added') return <div style={{ color: '#4ade80' }} className="my-0.5">✅ {event.date} — {event.title}</div>
  if (event.type === 'event_skipped') return <div style={{ color: '#888' }} className="my-0.5">— {event.date} — {event.title} ({event.reason})</div>
  if (event.type === 'truck_added') return <div style={{ color: '#60a5fa' }} className="my-0.5">🚚 {event.date} — {event.name}</div>
  if (event.type === 'truck_skipped') return <div style={{ color: '#888' }} className="my-0.5">— {event.date} — {event.name} ({event.reason})</div>
  if (event.type === 'error') return <div style={{ color: '#f87171' }} className="my-0.5">❌ {event.message}</div>
  if (event.type === 'done') return null
  if (event.type === 'text') {
    const color = event.level === 'muted' ? '#888' : event.level === 'success' ? '#4ade80' : event.level === 'error' ? '#f87171' : '#d4d4d4'
    return <div style={{ color }} className="leading-5">{event.text}</div>
  }
  return null
}

export function ManualEventPaste({ breweryId }: { breweryId: string }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [running, setRunning] = useState(false)
  const [logs, setLogs] = useState<LogLine[]>([])
  const nextId = useRef(0)

  const addLog = useCallback((event: SyncEvent) => {
    setLogs(prev => [...prev, { ...event, id: nextId.current++ }])
  }, [])

  async function handleSubmit() {
    if (!text.trim() || running) return

    const { data: { session } } = await supabase.auth.getSession()
    const token = session?.access_token
    if (!token) { addLog({ type: 'error', message: 'Not authenticated' }); return }

    setLogs([])
    setRunning(true)

    try {
      const res = await fetch('/api/pipeline/events-manual-paste', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ breweryId, text }),
      })

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
        addLog({ type: 'error', message: err.error ?? `HTTP ${res.status}` })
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
          } catch { /* malformed */ }
        }
      }
    } catch (err) {
      addLog({ type: 'error', message: String(err) })
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="border-t pt-3 mt-1" style={{ borderColor: Colors.dividerLight }}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-widest hover:opacity-70 transition-opacity"
        style={{ color: Colors.textMuted }}
      >
        <span style={{ fontSize: 9, lineHeight: 1 }}>{open ? '▼' : '▶'}</span>
        Manual Paste
      </button>

      {open && (
        <div className="mt-2 space-y-2">
          <p className="text-[11px]" style={{ color: Colors.textMuted }}>
            Paste raw text from the brewery&apos;s events page. Claude will parse dates, titles, and times, then import anything not already in the database.
          </p>

          <textarea
            value={text}
            onChange={e => setText(e.target.value)}
            placeholder="Paste event calendar text here…"
            rows={6}
            className="w-full text-xs rounded border px-2 py-1.5 font-mono resize-y"
            style={{
              borderColor: Colors.dividerLight,
              backgroundColor: '#1A1A1A',
              color: '#d4d4d4',
              outline: 'none',
            }}
          />

          <button
            type="button"
            disabled={!text.trim() || running}
            onClick={handleSubmit}
            className="flex items-center gap-1.5 text-[11px] px-3 py-1 rounded font-semibold disabled:opacity-40 transition-opacity"
            style={{ backgroundColor: Colors.primaryDark, color: Colors.onPrimary }}
          >
            {running && <AdminSpinner className="h-3 w-3" />}
            {running ? 'Importing…' : 'Parse & Import'}
          </button>

          {(logs.length > 0 || running) && (
            <div
              className="rounded border overflow-y-auto text-xs font-mono"
              style={{ borderColor: Colors.dividerLight, backgroundColor: '#1A1A1A', maxHeight: 200, padding: '8px 10px' }}
            >
              {logs.map(line => <LogLineEl key={line.id} event={line} />)}
              {running && (
                <div className="flex items-center gap-2 mt-1" style={{ color: '#888' }}>
                  <AdminSpinner className="h-3 w-3" /><span>working…</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
