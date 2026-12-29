'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Colors } from '@/lib/colors'
import { supabase } from '@/lib/supabase'
import type { ConvertEvent } from '@/app/api/bulk-convert-brewery-images/route'

export function BulkConvertImagesButton({ breweryIds }: { breweryIds: string[] }) {
  const router = useRouter()
  const [running, setRunning] = useState(false)
  const [log, setLog] = useState<{ text: string; level?: string }[]>([])
  const [done, setDone] = useState(false)
  const logRef = useRef<HTMLDivElement>(null)

  function appendLog(text: string, level?: string) {
    setLog(prev => [...prev, { text, level }])
    setTimeout(() => logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' }), 50)
  }

  async function run() {
    if (running) return
    setRunning(true)
    setDone(false)
    setLog([])

    try {
      const { data: { session } } = await supabase.auth.getSession()
      const token = session?.access_token
      if (!token) { appendLog('Not authenticated', 'error'); return }

      const res = await fetch('/api/bulk-convert-brewery-images', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ breweryIds }),
      })

      if (!res.ok || !res.body) {
        const json = await res.json() as { error?: string }
        appendLog(json.error ?? 'Request failed', 'error')
        return
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buf = ''
      while (true) {
        const { done: streamDone, value } = await reader.read()
        if (streamDone) break
        buf += decoder.decode(value, { stream: true })
        const lines = buf.split('\n')
        buf = lines.pop() ?? ''
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const event = JSON.parse(line.slice(6)) as ConvertEvent
            if (event.type === 'text') appendLog(event.text, event.level)
            else if (event.type === 'done') {
              setDone(true)
              if (event.converted > 0) router.refresh()
            } else if (event.type === 'error') {
              appendLog(event.message, 'error')
            }
          } catch { /* skip */ }
        }
      }
    } finally {
      setRunning(false)
    }
  }

  const logColor = (level?: string) => {
    if (level === 'error') return Colors.error
    if (level === 'success') return '#4ade80'
    if (level === 'muted') return Colors.textMuted
    return Colors.textSecondary
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => void run()}
        disabled={running}
        className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide rounded transition-opacity disabled:opacity-40"
        style={{
          backgroundColor: Colors.surface,
          color: Colors.primaryDark,
          border: `1px solid ${Colors.primaryDark}`,
          fontFamily: 'var(--font-fjalla-one)',
        }}
      >
        {running ? 'Converting…' : done ? 'Convert PNG→WebP again' : 'Convert PNG→WebP'}
      </button>

      {log.length > 0 && (
        <div
          ref={logRef}
          className="rounded border p-2 max-h-40 overflow-y-auto font-mono text-[11px] space-y-0.5"
          style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surfaceLight }}
        >
          {log.map((entry, i) => (
            <div key={i} style={{ color: logColor(entry.level) }}>{entry.text}</div>
          ))}
        </div>
      )}
    </div>
  )
}
