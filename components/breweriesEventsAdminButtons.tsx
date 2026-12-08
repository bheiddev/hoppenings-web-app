'use client'

export function AdminSpinner({ className = 'h-3 w-3' }: { className?: string }) {
  return (
    <svg
      className={`animate-spin flex-shrink-0 ${className}`}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
    >
      <circle
        className="opacity-25"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="4"
      />
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
      />
    </svg>
  )
}

export type AdminButtonVariant = 'edit' | 'delete' | 'accept' | 'reject' | 'add' | 'cancel' | 'save'

// CSS vars (--staff-btn-*) are set by StaffThemeProvider so brewery branding can override.
const variantClass: Record<AdminButtonVariant, string> = {
  edit:
    'text-[#2D2926] bg-[#FFFFFF] border-[var(--staff-btn-secondary,#5D2525)] hover:enabled:bg-[#F2EEE9] hover:enabled:border-[var(--staff-btn-primary,#3A1515)]',
  delete:
    'text-[#2D2926] bg-[#FFFFFF] border-[#C62828] hover:enabled:bg-[#C62828]/10 hover:enabled:text-[#C62828] hover:enabled:border-[#B71C1C]',
  accept:
    'text-[#2D2926] bg-[#FFFFFF] border-[#2D5A27] hover:enabled:bg-[#2D5A27]/10 hover:enabled:text-[#2D5A27] hover:enabled:border-[#1B3D18]',
  reject:
    'text-[#2D2926] bg-[#FFFFFF] border-[#C62828] hover:enabled:bg-[#C62828]/10 hover:enabled:text-[#C62828] hover:enabled:border-[#B71C1C]',
  add: 'text-[#FFFFFF] bg-[var(--staff-btn-primary,#5D2525)] border-transparent hover:enabled:brightness-[0.92]',
  cancel:
    'text-[#2D2926] bg-[#F2EEE9] border-[#E5DFD6] hover:enabled:bg-[#E5DFD6] hover:enabled:border-[#D4CDC2]',
  save: 'text-[#FFFFFF] bg-[var(--staff-btn-primary,#5D2525)] border-transparent hover:enabled:brightness-[0.92]',
}

export function AdminButton({
  variant,
  loading = false,
  disabled = false,
  children,
  onClick,
  type = 'button',
  className = '',
}: {
  variant: AdminButtonVariant
  loading?: boolean
  disabled?: boolean
  children: React.ReactNode
  onClick?: () => void
  type?: 'button' | 'submit'
  className?: string
}) {
  const isCompact = variant !== 'cancel' && variant !== 'save'
  const isDisabled = disabled || loading

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center gap-1 border transition-colors duration-150 disabled:cursor-not-allowed ${
        isDisabled && !loading ? 'opacity-50' : ''
      } ${loading ? 'cursor-wait' : ''} ${variantClass[variant]} ${
        isCompact ? 'px-2 py-1 text-xs rounded' : 'px-4 py-2 rounded font-medium'
      } ${className}`}
    >
      {loading && <AdminSpinner className="h-3 w-3" />}
      {children}
    </button>
  )
}

/** Compact header action for bulk delete with confirm. Hidden when count is 0. */
export function AdminDeleteAllButton({
  count,
  itemLabel,
  scopeLabel,
  disabled = false,
  loading = false,
  onConfirm,
  className = 'shrink-0 font-medium',
}: {
  count: number
  /** Plural noun, e.g. "proposed events" */
  itemLabel: string
  /** Optional scope, e.g. brewery name */
  scopeLabel?: string
  disabled?: boolean
  loading?: boolean
  onConfirm: () => void | Promise<void>
  className?: string
}) {
  if (count <= 0) return null

  return (
    <AdminButton
      variant="delete"
      disabled={disabled}
      loading={loading}
      className={className}
      onClick={() => {
        const scope = scopeLabel ? ` for ${scopeLabel}` : ''
        const confirmed = window.confirm(`Delete all ${count} ${itemLabel}${scope}?`)
        if (!confirmed) return
        void onConfirm()
      }}
    >
      Delete all
    </AdminButton>
  )
}
