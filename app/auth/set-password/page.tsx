'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  AuthError,
  AuthField,
  AuthInput,
  AuthPrimaryButton,
  AuthShell,
  AuthSuccess,
} from '@/components/auth/AuthShell'
import { useAuth } from '@/components/auth/AuthProvider'
import { updatePassword } from '@/lib/auth/authService'
import { Colors } from '@/lib/colors'

const MIN_PASSWORD_LENGTH = 8

function EyeIcon({ visible }: { visible: boolean }) {
  return visible ? (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94" />
      <path d="M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19" />
      <line x1="1" y1="1" x2="23" y2="23" />
    </svg>
  ) : (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

export default function SetPasswordPage() {
  const router = useRouter()
  const { clearPasswordRecovery, needsDisplayName, isLoading, isAuthenticated } = useAuth()
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [loading, setLoading] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)

    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters`)
      return
    }
    if (password !== confirm) {
      setError('Passwords do not match')
      return
    }

    setLoading(true)
    const result = await updatePassword(password)
    setLoading(false)

    if (!result.success) {
      setError(result.error ?? 'Failed to update password')
      return
    }

    clearPasswordRecovery()
    setSuccess(true)

    setTimeout(() => {
      router.replace(needsDisplayName ? '/auth/display-name' : '/profile')
    }, 800)
  }

  if (!isLoading && !isAuthenticated) {
    return (
      <AuthShell title="Set new password" subtitle="Open the reset link from your email to continue.">
        <AuthError message="Your reset session expired. Request a new password reset email." />
      </AuthShell>
    )
  }

  return (
    <AuthShell title="Set new password" subtitle="Choose a new password for your Hoppenings account.">
      <AuthError message={error} />
      <AuthSuccess message={success ? 'Password updated.' : null} />
      <form onSubmit={handleSubmit}>
        <AuthField label="New password (min 8 characters)">
          <div className="relative">
            <AuthInput
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={loading || success}
              style={{ paddingRight: '2.5rem' }}
            />
            <button
              type="button"
              onClick={() => setShowPassword(v => !v)}
              className="absolute inset-y-0 right-0 flex items-center px-3"
              style={{ color: Colors.textMuted }}
              tabIndex={-1}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              <EyeIcon visible={showPassword} />
            </button>
          </div>
        </AuthField>
        <AuthField label="Confirm password">
          <div className="relative">
            <AuthInput
              type={showConfirm ? 'text' : 'password'}
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              disabled={loading || success}
              style={{ paddingRight: '2.5rem' }}
            />
            <button
              type="button"
              onClick={() => setShowConfirm(v => !v)}
              className="absolute inset-y-0 right-0 flex items-center px-3"
              style={{ color: Colors.textMuted }}
              tabIndex={-1}
              aria-label={showConfirm ? 'Hide password' : 'Show password'}
            >
              <EyeIcon visible={showConfirm} />
            </button>
          </div>
        </AuthField>
        <AuthPrimaryButton loading={loading} disabled={success}>
          Update password
        </AuthPrimaryButton>
      </form>
    </AuthShell>
  )
}
