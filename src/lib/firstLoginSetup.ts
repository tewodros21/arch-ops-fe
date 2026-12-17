/** Session-only flag: after first password change, offer an optional profile photo once. */
const PENDING_PHOTO_KEY = 'archops_pending_profile_photo'

export function markPendingProfilePhoto() {
  try {
    sessionStorage.setItem(PENDING_PHOTO_KEY, '1')
  } catch {
    // Private mode / blocked storage — photo step is optional, so ignore.
  }
}

export function clearPendingProfilePhoto() {
  try {
    sessionStorage.removeItem(PENDING_PHOTO_KEY)
  } catch {
    // ignore
  }
}

export function hasPendingProfilePhoto() {
  try {
    return sessionStorage.getItem(PENDING_PHOTO_KEY) === '1'
  } catch {
    return false
  }
}
