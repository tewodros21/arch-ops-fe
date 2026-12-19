import { djangoBackend } from './django'

export { NOTIFICATION_CACHE_KEY } from './django'
import type { Backend } from './types'

/** The Django REST API (public/docs/openapi.yaml) */
export const backend: Backend = djangoBackend

export { API_BASE_URL } from './config'
export { getAccessToken } from './http'
export type * from './types'
