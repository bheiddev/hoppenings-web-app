'use client'

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Colors } from '@/lib/colors'
import { AdminButton, AdminSpinner } from '@/components/breweriesEventsAdminButtons'
import { supabase } from '@/lib/supabase'
import type { SyncEvent } from '@/lib/crawlerTypes'

type SampleBeer = { name: string; style?: string; abv?: string }

type ConfigFound = {
  type: 'config_found'
  config: unknown
  beersFound: number
  sampleBeers: SampleBeer[]
  notes?: string
}
type DiscoveryFailed = {
  type: 'discovery_failed'
  reason: string
  suggestion?: string
}
type StreamEvent = SyncEvent | ConfigFound | DiscoveryFailed

type LogLine = StreamEvent & { id: number }
type RunState = 'idle' | 'running' | 'success' | 'failed' | 'error'

interface Props {
  breweryId: string
  breweryName: string
  websiteUrl: string
}

export function BeerReleaseDiscoveryControl({ breweryId, breweryName, websiteUrl }: Props) {
  const router = useRouter()
  const [runState, setRunState] = useState<RunState>('idle')
  const [logs, setLogs] = useState<LogLine[]>([])
  const [result, setResult] = useState<ConfigFound | null>(null)
  const [failureMsg, setFailureMsg] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const [saveError, setSaveError] = useState<string | null>(null)
  const logContainerRef = useRef<HTMLDivElement>(null)
  const nextId = useRef(0)

  function addLog(event: StreamEvent) {
    setLogs(prev => [...prev, { ...event, id: nextId.current++ }])
    setTimeout(() => {
      const el = logContainerRef.current
      if (el) el.scrollTop = el.scrollHeight
    }, 50)
  }

  async function handleRun() {
    setRunState('running')
    setLogs([])
    setResult(null)
    setFailureMsg(null)
    setCopied(false)

    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.access_token) {
      addLog({ type: 'error', message: 'Not authenticated. Please sign in.' })
      setRunState('error')
      return
    }

    try {
      const res = await fetch('/api/brewery-releases-discover', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ breweryId, breweryName, websiteUrl }),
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
      let finalState: RunState = 'running'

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
              setResult(event)
              finalState = 'success'
            } else if (event.type === 'discovery_failed') {
              setFailureMsg(event.reason + (event.suggestion ? `\n\n${event.suggestion}` : ''))
              finalState = 'failed'
            } else if (event.type === 'error') {
              finalState = 'error'
              addLog(event)
            } else if (event.type !== 'done') {
              addLog(event)
            }
          } catch { /* malformed line */ }
        }
      }

      setRunState(finalState === 'running' ? 'failed' : finalState)
    } catch (err) {
      addLog({ type: 'error', message: String(err) })
      setRunState('error')
    }
  }

  function handleClear() {
    setLogs([])
    setResult(null)
    setFailureMsg(null)
    setRunState('idle')
    setCopied(false)
    setSaveState('idle')
    setSaveError(null)
  }

  async function handleSave() {
    if (!result) return
    setSaveState('saving')
    setSaveError(null)

    const { data: { session } } = await supabase.auth.getSession()
    if (!session?.access_token) {
      setSaveState('error')
      setSaveError('Not authenticated. Please sign in.')
      return
    }

    try {
      const res = await fetch('/api/brewery-crawler-configs', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ breweryId, configType: 'releases', config: result.config }),
      })

      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }))
        setSaveState('error')
        setSaveError(err.error ?? `HTTP ${res.status}`)
        return
      }

      setSaveState('saved')
      router.refresh()
    } catch (err) {
      setSaveState('error')
      setSaveError(String(err))
    }
  }

  function configSnippet(): string {
    if (!result) return ''
    const configStr = JSON.stringify(result.config, null, 2)
      .split('\n')
      .join('\n  ')
    return `  // ${breweryName}\n  '${breweryId}': ${configStr},`
  }

  async function handleCopy() {
    await navigator.clipboard.writeText(configSnippet())
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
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
          Discover Beer Releases
        </h3>
        <p className="text-sm leading-relaxed" style={{ color: Colors.textSecondary }}>
          AI agent probes{' '}
          <a
            href={websiteUrl}
            target="_blank"
            rel="noreferrer"
            className="underline hover:opacity-80"
            style={{ color: Colors.primaryDark }}
          >
            {websiteUrl}
          </a>{' '}
          to find the taplist or beer menu.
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
          {runState === 'running'
            ? 'Discovering…'
            : runState === 'success'
            ? 'Re-discover'
            : runState === 'failed' || runState === 'error'
            ? 'Try again'
            : 'Discover'}
        </AdminButton>
        {runState !== 'idle' && (
          <AdminButton variant="cancel" onClick={handleClear}>
            Clear
          </AdminButton>
        )}
      </div>

      {/* Live log */}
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
          {logs.map(line => (
            <LogLineRow key={(line as LogLine).id} event={line} />
          ))}
          {runState === 'running' && (
            <div className="flex items-center gap-2 mt-1" style={{ color: '#888' }}>
              <AdminSpinner className="h-3 w-3" />
              <span>working…</span>
            </div>
          )}
        </div>
      )}

      {/* Success: save or copy config */}
      {runState === 'success' && result && (
        <div className="space-y-2">
          <p className="text-xs font-semibold" style={{ color: Colors.success }}>
            ✓ Config found — {result.beersFound} beer{result.beersFound !== 1 ? 's' : ''} confirmed
          </p>
          {result.sampleBeers.length > 0 && (
            <ul className="text-xs space-y-0.5" style={{ color: Colors.textSecondary }}>
              {result.sampleBeers.map((b, i) => (
                <li key={i}>
                  • {b.name}
                  {b.style ? <span style={{ color: Colors.textMuted }}> — {b.style}</span> : null}
                  {b.abv ? <span style={{ color: Colors.textMuted }}> ({b.abv})</span> : null}
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <AdminButton
              variant="add"
              loading={saveState === 'saving'}
              disabled={saveState === 'saving' || saveState === 'saved'}
              onClick={handleSave}
            >
              {saveState === 'saved' ? '✓ Saved' : saveState === 'saving' ? 'Saving…' : 'Save & Activate'}
            </AdminButton>
            <button
              onClick={handleCopy}
              className="text-xs px-2 py-1 rounded border font-mono"
              style={{
                borderColor: Colors.dividerLight,
                color: copied ? Colors.success : Colors.textSecondary,
                backgroundColor: Colors.surfaceLight,
              }}
            >
              {copied ? 'Copied!' : 'Copy snippet'}
            </button>
          </div>
          {saveError && (
            <p className="text-xs" style={{ color: Colors.error }}>{saveError}</p>
          )}
          {saveState !== 'saved' && (
            <pre
              className="text-xs font-mono rounded border overflow-x-auto"
              style={{
                borderColor: Colors.dividerLight,
                backgroundColor: '#1A1A1A',
                color: '#d4d4d4',
                padding: '10px 12px',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-all',
              }}
            >
              {configSnippet()}
            </pre>
          )}
          {result.notes && (
            <p className="text-xs" style={{ color: Colors.textMuted }}>
              {result.notes}
            </p>
          )}
        </div>
      )}

      {/* Failure */}
      {(runState === 'failed' || runState === 'error') && failureMsg && (
        <p
          className="text-xs rounded border px-3 py-2 whitespace-pre-wrap"
          style={{
            borderColor: Colors.error,
            backgroundColor: '#FEE2E2',
            color: Colors.error,
          }}
        >
          {failureMsg}
        </p>
      )}
    </div>
  )
}

function LogLineRow({ event }: { event: StreamEvent }) {
  if (event.type === 'text') {
    const color =
      event.level === 'muted' ? '#888' :
      event.level === 'success' ? '#4ade80' :
      event.level === 'error' ? '#f87171' :
      '#d4d4d4'
    return <div style={{ color }} className="leading-5">{event.text}</div>
  }
  if (event.type === 'error') {
    return <div style={{ color: '#f87171' }} className="my-0.5">❌ {event.message}</div>
  }
  return null
}
