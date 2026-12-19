import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { backend, type ApiError } from '@/api'
import { clearPendingProfilePhoto } from '@/lib/firstLoginSetup'
import { clearQueries, invalidateQueries } from '@/lib/queryCache'
import type { Profile } from '@/types'

interface AuthState {
  profile: Profile | null
  loading: boolean
  signIn: (email: string, password: string) => Promise<{ error: ApiError | null }>
  signOut: () => Promise<void>
  /** Re-reads the signed-in profile after it was edited (name, role, department) */
  refreshProfile: () => Promise<void>
}

const AuthContext = createContext<AuthState | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  async function loadProfile() {
    invalidateQueries('auth:me')
    setProfile(await backend.auth.me())
  }

  useEffect(() => {
    backend.auth
      .me()
      .then(setProfile)
      .finally(() => setLoading(false))

    return backend.auth.onChange((signedIn) => {
      if (signedIn) loadProfile()
      else {
        clearQueries()
        setProfile(null)
      }
    })
  }, [])

  async function signIn(email: string, password: string) {
    const { error } = await backend.auth.signIn(email, password)
    if (error) return { error }
    // Load profile and commit it before Login navigates, so ProtectedRoute
    // already sees the user (stale tokens used to skip the session listener).
    const me = await backend.auth.me()
    if (!me) {
      await backend.auth.signOut()
      return { error: { message: 'Could not load your profile', code: 'unknown' as const } }
    }
    flushSync(() => setProfile(me))
    return { error: null }
  }

  async function signOut() {
    clearPendingProfilePhoto()
    await backend.auth.signOut()
    clearQueries()
    setProfile(null)
  }

  return (
    <AuthContext.Provider value={{ profile, loading, signIn, signOut, refreshProfile: loadProfile }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
