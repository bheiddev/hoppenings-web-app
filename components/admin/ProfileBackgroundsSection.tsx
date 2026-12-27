'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Colors } from '@/lib/colors'
import { supabase } from '@/lib/supabase'
import type { GenerateEvent } from '@/app/api/profile-backgrounds/generate/route'

type ImageEntry = {
  name: string
  size?: number
  createdAt?: string
  publicUrl: string
}

function fmtBytes(b?: number): string {
  if (!b) return ''
  if (b >= 1_000_000) return `${(b / 1_000_000).toFixed(1)} MB`
  return `${Math.round(b / 1024)} KB`
}

function CopyButton({ url }: { url: string }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    await navigator.clipboard.writeText(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <button
      type="button"
      onClick={copy}
      className="text-[10px] px-2 py-0.5 rounded font-semibold transition-colors"
      style={{
        backgroundColor: copied ? '#4ade80' : Colors.surface,
        color: copied ? '#000' : Colors.primaryDark,
        border: `1px solid ${copied ? '#4ade80' : Colors.primaryDark}`,
      }}
    >
      {copied ? 'Copied!' : 'Copy URL'}
    </button>
  )
}

function AiGeneratePanel({ onGenerated }: { onGenerated: () => void }) {
  const [prompt, setPrompt] = useState('')
  const [running, setRunning] = useState(false)
  const [log, setLog] = useState<{ text: string; level?: string }[]>([])
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const logRef = useRef<HTMLDivElement>(null)

  function appendLog(text: string, level?: string) {
    setLog(prev => [...prev, { text, level }])
    setTimeout(() => logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' }), 50)
  }

  async function generate() {
    if (!prompt.trim() || running) return
    setRunning(true)
    setLog([])
    setPreviewUrl(null)

    try {
      const { data: { session } } = await supabase.auth.getSession()
      const token = session?.access_token
      if (!token) { appendLog('Not authenticated', 'error'); return }

      const res = await fetch('/api/profile-backgrounds/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ prompt }),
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
        const { done, value } = await reader.read()
        if (done) break
        buf += decoder.decode(value, { stream: true })
        const lines = buf.split('\n')
        buf = lines.pop() ?? ''
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const event = JSON.parse(line.slice(6)) as GenerateEvent
            if (event.type === 'text') appendLog(event.text, event.level)
            else if (event.type === 'done') {
              setPreviewUrl(event.imageUrl)
              onGenerated()
            } else if (event.type === 'error') {
              appendLog(event.message, 'error')
            }
          } catch { /* skip malformed line */ }
        }
      }
    } finally {
      setRunning(false)
    }
  }

  const logColor = (level?: string) => {
    if (level === 'error') return Colors.error
    if (level === 'success') return Colors.success
    if (level === 'muted') return Colors.textMuted
    return Colors.textSecondary
  }

  return (
    <div
      className="rounded-lg border p-5 space-y-4"
      style={{ borderColor: Colors.accent + '55', backgroundColor: 'rgba(248,199,1,0.03)' }}
    >
      <div>
        <h3
          className="text-sm font-bold uppercase tracking-wide mb-1"
          style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
        >
          Generate with AI
        </h3>
        <p className="text-xs" style={{ color: Colors.textMuted }}>
          Claude analyzes up to 5 existing images to extract the style, then DALL-E 3 generates a new one matching it.
        </p>
      </div>

      <div className="flex gap-2">
        <input
          type="text"
          value={prompt}
          onChange={e => setPrompt(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') void generate() }}
          placeholder="e.g. snowy mountain peaks at dusk with pine forests"
          disabled={running}
          className="flex-1 rounded border px-3 py-2 text-sm"
          style={{
            borderColor: Colors.border,
            backgroundColor: Colors.surface,
            color: Colors.textPrimary,
            fontFamily: 'var(--font-be-vietnam-pro)',
          }}
        />
        <button
          type="button"
          onClick={() => void generate()}
          disabled={running || !prompt.trim()}
          className="shrink-0 rounded px-4 py-2 text-sm font-bold uppercase tracking-wide transition-opacity disabled:opacity-40"
          style={{
            backgroundColor: Colors.accent,
            color: Colors.primaryDark,
            fontFamily: 'var(--font-fjalla-one)',
          }}
        >
          {running ? 'Generating…' : 'Generate'}
        </button>
      </div>

      {log.length > 0 && (
        <div
          ref={logRef}
          className="rounded border p-3 max-h-36 overflow-y-auto font-mono text-[11px] space-y-0.5"
          style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surfaceLight }}
        >
          {log.map((entry, i) => (
            <div key={i} style={{ color: logColor(entry.level) }}>{entry.text}</div>
          ))}
        </div>
      )}

      {previewUrl && (
        <div className="space-y-2">
          <p className="text-xs font-semibold" style={{ color: Colors.success }}>Generated — saved to gallery below</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewUrl}
            alt="AI generated profile background"
            className="w-full rounded-lg object-cover"
            style={{ aspectRatio: '16/9', maxHeight: 240 }}
          />
        </div>
      )}
    </div>
  )
}

export function ProfileBackgroundsSection() {
  const [images, setImages] = useState<ImageEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [deletingName, setDeletingName] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  async function getToken(): Promise<string | null> {
    const { data: { session } } = await supabase.auth.getSession()
    return session?.access_token ?? null
  }

  const loadImages = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const token = await getToken()
      if (!token) { setError('Not authenticated'); return }
      const res = await fetch('/api/profile-backgrounds', {
        headers: { Authorization: `Bearer ${token}` },
      })
      const json = await res.json() as { images?: ImageEntry[]; error?: string }
      if (!res.ok) { setError(json.error ?? 'Failed to load'); return }
      setImages(json.images ?? [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void loadImages() }, [loadImages])

  async function uploadFiles(files: FileList | File[]) {
    const fileArr = Array.from(files)
    if (fileArr.length === 0) return
    setUploading(true)
    setError(null)
    try {
      const token = await getToken()
      if (!token) { setError('Not authenticated'); return }
      for (const file of fileArr) {
        const form = new FormData()
        form.append('file', file)
        const res = await fetch('/api/profile-backgrounds', {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: form,
        })
        const json = await res.json() as { publicUrl?: string; error?: string }
        if (!res.ok) { setError(json.error ?? 'Upload failed'); return }
      }
      await loadImages()
    } finally {
      setUploading(false)
    }
  }

  async function deleteImage(name: string) {
    if (!confirm(`Delete "${name}"? This cannot be undone.`)) return
    setDeletingName(name)
    try {
      const token = await getToken()
      if (!token) return
      const res = await fetch(`/api/profile-backgrounds?name=${encodeURIComponent(name)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (res.ok) setImages(prev => prev.filter(i => i.name !== name))
      else {
        const json = await res.json() as { error?: string }
        setError(json.error ?? 'Delete failed')
      }
    } finally {
      setDeletingName(null)
    }
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault()
    setDragOver(false)
    if (e.dataTransfer.files.length > 0) void uploadFiles(e.dataTransfer.files)
  }

  return (
    <div className="space-y-6 py-4">
      <div>
        <h2 className="text-lg font-bold uppercase tracking-wide" style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}>
          Profile Backgrounds
        </h2>
        <p className="mt-1 text-sm" style={{ color: Colors.textSecondary }}>
          Upload background images for mobile app user profiles. All images are publicly accessible via stable URLs that the mobile app can reference directly.
        </p>
      </div>

      <AiGeneratePanel onGenerated={loadImages} />

      {/* Upload area */}
      <div
        onDragOver={e => { e.preventDefault(); setDragOver(true) }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        className="rounded-lg border-2 border-dashed flex flex-col items-center justify-center gap-3 py-10 px-6 transition-colors cursor-pointer"
        style={{
          borderColor: dragOver ? Colors.primaryDark : Colors.dividerLight,
          backgroundColor: dragOver ? 'rgba(58,21,21,0.04)' : 'transparent',
        }}
        onClick={() => inputRef.current?.click()}
      >
        <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke={Colors.textMuted} strokeWidth="1.5">
          <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        <div className="text-center">
          <p className="text-sm font-semibold" style={{ color: Colors.textDark }}>
            {uploading ? 'Uploading…' : 'Drag & drop images here'}
          </p>
          <p className="text-xs mt-0.5" style={{ color: Colors.textMuted }}>
            or click to browse · JPEG, PNG, WebP · max 10 MB each
          </p>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          className="hidden"
          onChange={e => { if (e.target.files) void uploadFiles(e.target.files) }}
        />
      </div>

      {error && (
        <p className="text-sm rounded px-3 py-2" style={{ color: '#f87171', backgroundColor: 'rgba(248,113,113,0.08)', border: '1px solid rgba(248,113,113,0.2)' }}>
          {error}
        </p>
      )}

      {/* Image grid */}
      {loading ? (
        <p className="text-sm" style={{ color: Colors.textMuted }}>Loading…</p>
      ) : images.length === 0 ? (
        <p className="text-sm" style={{ color: Colors.textMuted }}>No background images uploaded yet.</p>
      ) : (
        <>
          <p className="text-xs" style={{ color: Colors.textMuted }}>{images.length} image{images.length !== 1 ? 's' : ''}</p>
          <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))' }}>
            {images.map(img => (
              <div
                key={img.name}
                className="rounded-lg border overflow-hidden"
                style={{ borderColor: Colors.dividerLight }}
              >
                {/* Thumbnail */}
                <div className="relative bg-neutral-100" style={{ aspectRatio: '16/9' }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={img.publicUrl}
                    alt={img.name}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                  {/* Delete button */}
                  <button
                    type="button"
                    disabled={deletingName === img.name}
                    onClick={() => void deleteImage(img.name)}
                    className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full flex items-center justify-center transition-opacity hover:opacity-80 disabled:opacity-40"
                    style={{ backgroundColor: 'rgba(0,0,0,0.6)', color: '#fff' }}
                    title="Delete"
                  >
                    {deletingName === img.name ? '…' : '×'}
                  </button>
                </div>

                {/* Info + actions */}
                <div className="p-2 space-y-1.5">
                  <p className="text-[11px] font-medium truncate" style={{ color: Colors.textDark }} title={img.name}>
                    {img.name}
                  </p>
                  {img.size && (
                    <p className="text-[10px]" style={{ color: Colors.textMuted }}>{fmtBytes(img.size)}</p>
                  )}
                  <CopyButton url={img.publicUrl} />
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
