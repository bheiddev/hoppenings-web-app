import { Colors } from '@/lib/colors'

export default function AdminLoading() {
  return (
    <div
      className="flex min-h-[60vh] w-full flex-col items-center justify-center gap-4 px-4"
      role="status"
      aria-live="polite"
      aria-label="Loading admin"
    >
      <span
        className="inline-block h-10 w-10 animate-spin rounded-full border-[3px] border-solid"
        style={{
          borderColor: Colors.dividerLight,
          borderTopColor: Colors.primaryDark,
        }}
        aria-hidden
      />
      <p
        className="text-sm font-medium"
        style={{ color: Colors.textSecondary, fontFamily: 'var(--font-be-vietnam-pro)' }}
      >
        Loading admin…
      </p>
    </div>
  )
}
