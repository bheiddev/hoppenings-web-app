'use client'

import { useCallback, useEffect, useState } from 'react'
import { Colors } from '@/lib/colors'
import { AdminButton } from '@/components/breweriesEventsAdminButtons'
import { getSupabaseBrowser } from '@/lib/supabaseBrowser'
import {
  listPushNotificationRequests,
  submitStaffPushRequest,
  type PushRequestRow,
} from '@/app/admin/staffActions'

const inputStyle = {
  borderColor: Colors.dividerLight,
  color: Colors.textDark,
  backgroundColor: Colors.surface,
} as const

export function StaffPushSection({ breweryId }: { breweryId: string }) {
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [rows, setRows] = useState<PushRequestRow[]>([])
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    setLoading(true)
    const supabase = getSupabaseBrowser()
    const {
      data: { session },
    } = await supabase.auth.getSession()
    const token = session?.access_token
    if (!token) {
      setError('Not signed in')
      setLoading(false)
      return
    }
    const result = await listPushNotificationRequests({
      accessToken: token,
      breweryId,
    })
    setRows(result.rows)
    if (result.error) setError(result.error)
    setLoading(false)
  }, [breweryId])

  useEffect(() => {
    void refresh()
  }, [refresh])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setSuccess(null)
    setSubmitting(true)
    try {
      const supabase = getSupabaseBrowser()
      const {
        data: { session },
      } = await supabase.auth.getSession()
      const token = session?.access_token
      if (!token) throw new Error('Not signed in')

      const result = await submitStaffPushRequest({
        accessToken: token,
        breweryId,
        title,
        body,
      })
      if (!result.ok) throw new Error(result.error)
      setTitle('')
      setBody('')
      setSuccess('Submitted — Hoppenings will review and send it.')
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submit failed')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="space-y-8">
      <div>
        <h2
          className="text-2xl font-bold"
          style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
        >
          Push Notifications
        </h2>
        <p className="mt-1 text-sm max-w-3xl" style={{ color: Colors.textSecondary }}>
          Write a push notification. Hoppenings reviews and sends it for you.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-4 rounded-lg border p-4 sm:p-5 max-w-2xl"
        style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
      >
        <div>
          <label className="block text-sm font-medium mb-1" style={{ color: Colors.textDark }}>
            Title
          </label>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full px-3 py-2 border rounded"
            style={inputStyle}
          />
        </div>
        <div>
          <label className="block text-sm font-medium mb-1" style={{ color: Colors.textDark }}>
            Body
          </label>
          <textarea
            required
            rows={4}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            className="w-full px-3 py-2 border rounded"
            style={inputStyle}
          />
        </div>
        {error ? (
          <p className="text-sm" style={{ color: Colors.error }}>
            {error}
          </p>
        ) : null}
        {success ? (
          <p className="text-sm" style={{ color: Colors.success }}>
            {success}
          </p>
        ) : null}
        <AdminButton type="submit" variant="save" loading={submitting} disabled={submitting}>
          {submitting ? 'Submitting…' : 'Submit for approval'}
        </AdminButton>
      </form>

      <div>
        <h3
          className="text-lg font-semibold mb-3"
          style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
        >
          Your requests
        </h3>
        {loading ? (
          <p className="text-sm" style={{ color: Colors.textMuted }}>
            Loading…
          </p>
        ) : rows.length === 0 ? (
          <p className="text-sm" style={{ color: Colors.textMuted }}>
            No push requests yet.
          </p>
        ) : (
          <div className="space-y-3">
            {rows.map((row) => (
              <div
                key={row.id}
                className="rounded-lg border p-4"
                style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
              >
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <span
                    className="text-xs font-semibold uppercase tracking-wide px-2 py-0.5 rounded"
                    style={{
                      backgroundColor: Colors.surfaceLight,
                      color: Colors.textSecondary,
                    }}
                  >
                    {row.status}
                  </span>
                  <span className="text-xs" style={{ color: Colors.textMuted }}>
                    {new Date(row.createdAt).toLocaleString()}
                  </span>
                </div>
                <p className="font-semibold" style={{ color: Colors.textDark }}>
                  {row.title}
                </p>
                <p className="text-sm mt-1" style={{ color: Colors.textSecondary }}>
                  {row.body}
                </p>
                {row.reviewNote ? (
                  <p className="text-xs mt-2" style={{ color: Colors.textMuted }}>
                    Note: {row.reviewNote}
                  </p>
                ) : null}
                {row.sendError ? (
                  <p className="text-xs mt-2" style={{ color: Colors.error }}>
                    {row.sendError}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}
