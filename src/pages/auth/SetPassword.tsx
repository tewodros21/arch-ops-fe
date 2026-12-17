import { useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { Camera, KeyRound, LogOut } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { changePassword, uploadMyAvatar } from '@/services/account'
import { notify } from '@/lib/notify'
import { Avatar, Button } from '@/components/ui'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { focusFormField } from '@/lib/focusField'
import {
  clearPendingProfilePhoto,
  hasPendingProfilePhoto,
  markPendingProfilePhoto,
} from '@/lib/firstLoginSetup'

/** Shown instead of the app when an admin-created account signs in with its temporary password,
 *  then optionally offers a profile photo before entering ArchOps. */
export function SetPassword() {
  const { profile, refreshProfile, signOut } = useAuth()
  const navigate = useNavigate()
  const fileRef = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<'password' | 'photo'>(() =>
    profile && !profile.must_change_password && hasPendingProfilePhoto() ? 'photo' : 'password',
  )
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [savingPhoto, setSavingPhoto] = useState(false)

  async function handlePasswordSubmit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!current) {
      setError('Enter your temporary password.')
      focusFormField('set-password-current')
      return
    }
    if (next.length < 8) {
      setError('Use at least 8 characters.')
      focusFormField('set-password-new')
      return
    }
    if (next !== confirm) {
      setError('The new passwords do not match.')
      focusFormField('set-password-confirm')
      return
    }
    if (next === current) {
      setError('Choose a password different from the temporary one.')
      focusFormField('set-password-new')
      return
    }
    setBusy(true)
    const { error: apiError } = await changePassword(next, current)
    if (apiError) {
      setBusy(false)
      setError(apiError)
      return
    }
    markPendingProfilePhoto()
    await refreshProfile()
    setBusy(false)
    notify.success('Password set')
    setStep('photo')
  }

  async function handlePhotoSelected(file: File | undefined) {
    if (!file) return
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      notify.warning('Use a PNG, JPEG, or WEBP image')
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      notify.warning('Keep the photo under 2 MB')
      return
    }
    setSavingPhoto(true)
    const { error: uploadError } = await uploadMyAvatar(file)
    if (fileRef.current) fileRef.current.value = ''
    if (uploadError) {
      setSavingPhoto(false)
      notify.error(`Could not upload your photo: ${uploadError}`)
      return
    }
    await refreshProfile()
    setSavingPhoto(false)
    notify.success('Profile photo uploaded')
  }

  function finishSetup() {
    clearPendingProfilePhoto()
    notify.success('Welcome to ArchOps')
    navigate('/dashboard', { replace: true })
  }

  if (step === 'photo') {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[var(--canvas)] px-4 py-10">
        <div className="w-full max-w-md rounded-[1.75rem] bg-white p-6 sm:p-8">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--sun)] text-[var(--ink)]">
            <Camera size={22} />
          </span>
          <h1 className="mt-4 text-2xl font-black text-[var(--ink)]">Add a profile photo</h1>
          <p className="mt-1 text-sm text-[var(--ink-soft)]">
            {profile?.full_name ? `Nice to meet you, ${profile.full_name}. ` : ''}
            Optional — teammates will recognize you faster. You can change this later in Account.
          </p>

          <div className="mt-6 flex flex-col items-center gap-4">
            <Avatar initials={profile?.avatar_initials ?? 'AO'} size={88} src={profile?.avatar_url} />
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(event) => void handlePhotoSelected(event.target.files?.[0])}
            />
            <Button
              type="button"
              variant="outline"
              loading={savingPhoto}
              onClick={() => fileRef.current?.click()}
            >
              <Camera size={16} />
              {profile?.avatar_url ? 'Change photo' : 'Upload photo'}
            </Button>
          </div>

          <div className="mt-6 flex flex-col gap-2">
            <Button type="button" className="h-12 w-full" onClick={finishSetup}>
              {profile?.avatar_url ? 'Continue to ArchOps' : 'Skip for now'}
            </Button>
          </div>
          <button
            type="button"
            onClick={() => {
              clearPendingProfilePhoto()
              void signOut()
            }}
            className="focus-ring mx-auto mt-3 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-[var(--ink-soft)] hover:text-[var(--ink)]"
          >
            <LogOut size={15} />
            Sign out
          </button>
        </div>
      </main>
    )
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[var(--canvas)] px-4 py-10">
      <form onSubmit={handlePasswordSubmit} className="w-full max-w-md rounded-[1.75rem] bg-white p-6 sm:p-8">
        <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--sun)] text-[var(--ink)]">
          <KeyRound size={22} />
        </span>
        <h1 className="mt-4 text-2xl font-black text-[var(--ink)]">Set your own password</h1>
        <p className="mt-1 text-sm text-[var(--ink-soft)]">
          {profile?.full_name ? `Welcome, ${profile.full_name}. ` : ''}Your account was created with a temporary password.
          Choose a new one to continue.
        </p>

        <div className="mt-6 space-y-3">
          <div>
            <span className="mb-1.5 block text-sm font-medium text-[var(--ink)]">Temporary password</span>
            <PasswordInput id="set-password-current" autoComplete="current-password" label="Temporary password" value={current} onChange={setCurrent} />
          </div>
          <div>
            <span className="mb-1.5 block text-sm font-medium text-[var(--ink)]">New password</span>
            <PasswordInput id="set-password-new" autoComplete="new-password" label="New password" value={next} onChange={setNext} />
            <span className="mt-1 block text-xs text-slate-500">At least 8 characters, not only numbers, not a common password.</span>
          </div>
          <div>
            <span className="mb-1.5 block text-sm font-medium text-[var(--ink)]">Confirm new password</span>
            <PasswordInput id="set-password-confirm" autoComplete="new-password" label="Confirm new password" value={confirm} onChange={setConfirm} />
          </div>
        </div>

        {error && (
          <p role="alert" className="mt-4 rounded-2xl bg-[var(--accent-soft)] px-4 py-3 text-sm text-[var(--ink)]">
            {error}
          </p>
        )}

        <Button type="submit" loading={busy} className="mt-6 h-12 w-full">
          Save password and continue
        </Button>
        <button
          type="button"
          onClick={() => signOut()}
          className="focus-ring mx-auto mt-3 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-[var(--ink-soft)] hover:text-[var(--ink)]"
        >
          <LogOut size={15} />
          Sign out
        </button>
      </form>
    </main>
  )
}
