import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { hasPendingProfilePhoto } from '@/lib/firstLoginSetup'
import { SetPassword } from '@/pages/auth/SetPassword'

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { profile, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center" role="status" aria-label="Loading">
        <div className="h-10 w-10 animate-spin rounded-full border-[3px] border-[var(--accent)]/20 border-t-[var(--accent)]" />
      </div>
    )
  }

  if (!profile) return <Navigate to="/login" replace />
  // Temp password first; then optional profile photo before the app opens
  if (profile.must_change_password || hasPendingProfilePhoto()) return <SetPassword />

  // /change-password (forced-change page) is only for accounts that still need it
  if (location.pathname === '/change-password') {
    return <Navigate to="/dashboard" replace />
  }

  return <>{children}</>
}
