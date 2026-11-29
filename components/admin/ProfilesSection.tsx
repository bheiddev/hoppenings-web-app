import { AdminLineChart } from '@/components/admin/AdminLineChart'
import { Colors } from '@/lib/colors'
import type { ProfileRecentRow, ProfilesResult } from '@/lib/adminProfiles'

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div
      className="rounded-lg border p-4"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surfaceLight }}
    >
      <p
        className="text-xs font-semibold uppercase tracking-wide mb-1"
        style={{ color: Colors.textSecondary }}
      >
        {label}
      </p>
      <p
        className="text-2xl font-bold tabular-nums"
        style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
      >
        {value}
      </p>
      {hint ? (
        <p className="text-[11px] mt-1 leading-snug" style={{ color: Colors.textMuted }}>
          {hint}
        </p>
      ) : null}
    </div>
  )
}

function formatWhen(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('en-US', {
    timeZone: 'America/Denver',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function pct(part: number, whole: number): string {
  if (whole <= 0) return '0%'
  return `${Math.round((part / whole) * 100)}%`
}

function FlagPill({ ok, label }: { ok: boolean; label: string }) {
  const tone = ok ? Colors.success : Colors.textMuted
  return (
    <span
      className="inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide"
      style={{
        backgroundColor: `${tone}18`,
        color: tone,
        border: `1px solid ${tone}44`,
      }}
    >
      {label}
    </span>
  )
}

function RecentTable({ rows }: { rows: ProfileRecentRow[] }) {
  if (rows.length === 0) {
    return (
      <p className="text-sm" style={{ color: Colors.textSecondary }}>
        No profiles yet.
      </p>
    )
  }

  return (
    <div
      className="overflow-x-auto rounded-lg border max-h-[28rem] overflow-y-auto"
      style={{ borderColor: Colors.dividerLight, backgroundColor: Colors.surface }}
    >
      <table className="w-full min-w-[900px] text-left text-sm">
        <thead className="sticky top-0 z-10" style={{ backgroundColor: Colors.surfaceLight }}>
          <tr>
            {['Created', 'Person', 'Provider', 'Completeness', 'Roles'].map((h) => (
              <th
                key={h}
                className="px-4 py-3 font-semibold"
                style={{ color: Colors.textDark, fontFamily: 'var(--font-fjalla-one)' }}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={row.id}
              className="border-t align-top"
              style={{ borderColor: Colors.dividerLight }}
            >
              <td className="px-4 py-3 text-xs" style={{ color: Colors.textMuted }}>
                {formatWhen(row.createdAt)}
              </td>
              <td className="px-4 py-3">
                <div className="flex items-start gap-3">
                  {row.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={row.avatarUrl}
                      alt=""
                      className="h-9 w-9 rounded-full object-cover flex-shrink-0"
                      style={{ backgroundColor: Colors.surfaceLight }}
                    />
                  ) : (
                    <div
                      className="h-9 w-9 rounded-full flex-shrink-0"
                      style={{ backgroundColor: Colors.surfaceLight }}
                      aria-hidden
                    />
                  )}
                  <div className="min-w-0">
                    <div
                      className="font-semibold"
                      style={{
                        color: Colors.textPrimary,
                        fontFamily: 'var(--font-be-vietnam-pro)',
                      }}
                    >
                      {row.displayName?.trim() || 'No display name'}
                    </div>
                    {row.email ? (
                      <div className="text-xs mt-0.5" style={{ color: Colors.textSecondary }}>
                        {row.email}
                      </div>
                    ) : null}
                    <div
                      className="text-[11px] font-mono mt-1 break-all"
                      style={{ color: Colors.textMuted }}
                    >
                      {row.id}
                    </div>
                  </div>
                </div>
              </td>
              <td className="px-4 py-3 text-xs uppercase tracking-wide" style={{ color: Colors.textSecondary }}>
                {row.provider || '—'}
              </td>
              <td className="px-4 py-3">
                <div className="flex flex-wrap gap-1.5">
                  <FlagPill ok={row.hasDisplayName} label={row.hasDisplayName ? 'name' : 'no name'} />
                  <FlagPill ok={row.hasAvatar} label={row.hasAvatar ? 'photo' : 'no photo'} />
                </div>
              </td>
              <td className="px-4 py-3">
                <div className="flex flex-wrap gap-1.5">
                  {row.siteAdmin ? <FlagPill ok label="site admin" /> : null}
                  {row.breweryAdmin ? <FlagPill ok label="brewery admin" /> : null}
                  {!row.siteAdmin && !row.breweryAdmin ? (
                    <span className="text-xs" style={{ color: Colors.textMuted }}>
                      —
                    </span>
                  ) : null}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function ProfilesSection({ result }: { result: ProfilesResult }) {
  const { summary, last90Days, recent, error } = result

  return (
    <section className="space-y-8">
      <div>
        <h2
          className="text-2xl font-bold"
          style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
        >
          Profiles
        </h2>
        <p className="mt-1 text-sm max-w-3xl" style={{ color: Colors.textSecondary }}>
          Account rows from <code className="text-xs">profiles</code> (one per auth user). Days use
          Mountain Time. Tallies page through all profile rows.
        </p>
      </div>

      {error ? (
        <div
          className="rounded-lg border px-4 py-3 text-sm"
          style={{ borderColor: Colors.error, backgroundColor: '#FEE2E2', color: Colors.error }}
        >
          Failed to load profiles: {error}
        </div>
      ) : null}

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3">
        <StatCard
          label="Total profiles"
          value={summary.totalProfiles.toLocaleString()}
          hint={`${summary.createdToday.toLocaleString()} created today`}
        />
        <StatCard
          label="With display name"
          value={summary.withDisplayName.toLocaleString()}
          hint={`${pct(summary.withDisplayName, summary.totalProfiles)} · ${summary.missingDisplayName.toLocaleString()} missing`}
        />
        <StatCard
          label="With profile photo"
          value={summary.withAvatar.toLocaleString()}
          hint={`${pct(summary.withAvatar, summary.totalProfiles)} · ${summary.missingAvatar.toLocaleString()} missing`}
        />
        <StatCard
          label="Complete profiles"
          value={summary.completeProfiles.toLocaleString()}
          hint={`Name + photo · ${pct(summary.completeProfiles, summary.totalProfiles)}`}
        />
        <StatCard
          label="With email"
          value={summary.withEmail.toLocaleString()}
          hint={pct(summary.withEmail, summary.totalProfiles)}
        />
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatCard
          label="Site admins"
          value={summary.siteAdmins.toLocaleString()}
        />
        <StatCard
          label="Brewery admins"
          value={summary.breweryAdmins.toLocaleString()}
        />
        {summary.byProvider.slice(0, 2).map((row) => (
          <StatCard
            key={row.provider}
            label={`${row.provider} sign-in`}
            value={row.count.toLocaleString()}
            hint={pct(row.count, summary.totalProfiles)}
          />
        ))}
      </div>

      {summary.byProvider.length > 2 ? (
        <p className="text-xs" style={{ color: Colors.textMuted }}>
          Other providers:{' '}
          {summary.byProvider
            .slice(2)
            .map((row) => `${row.provider} ${row.count.toLocaleString()}`)
            .join(' · ')}
        </p>
      ) : null}

      <AdminLineChart
        title="New profiles · last 90 days"
        subtitle="Day-over-day account creation in Mountain Time. Hover a day for exact counts."
        model={last90Days}
      />

      <div className="space-y-3">
        <div>
          <h3
            className="text-lg font-semibold"
            style={{ color: Colors.primaryDark, fontFamily: 'var(--font-fjalla-one)' }}
          >
            Recent profiles
          </h3>
          <p className="text-sm" style={{ color: Colors.textSecondary }}>
            Latest {recent.length.toLocaleString()} accounts · newest first.
          </p>
        </div>
        <RecentTable rows={recent} />
      </div>
    </section>
  )
}
