/** Country-aware phone helpers for supplier contact / payment phone fields (not bank accounts). */

export type PhoneCountry = {
  code: string
  name: string
  dial: string
  /** Digits after the country code */
  localLength: number
}

/** Ethiopia first — default. Other options for suppliers abroad. */
export const PHONE_COUNTRIES: PhoneCountry[] = [
  { code: 'ET', name: 'Ethiopia', dial: '251', localLength: 9 },
  { code: 'KE', name: 'Kenya', dial: '254', localLength: 9 },
  { code: 'DJ', name: 'Djibouti', dial: '253', localLength: 8 },
  { code: 'SO', name: 'Somalia', dial: '252', localLength: 8 },
  { code: 'SS', name: 'South Sudan', dial: '211', localLength: 9 },
  { code: 'AE', name: 'United Arab Emirates', dial: '971', localLength: 9 },
  { code: 'US', name: 'United States', dial: '1', localLength: 10 },
  { code: 'GB', name: 'United Kingdom', dial: '44', localLength: 10 },
]

export const DEFAULT_PHONE_COUNTRY = PHONE_COUNTRIES[0]

export const PHONE_EXAMPLE = `9XXXXXXXX (${DEFAULT_PHONE_COUNTRY.name} +${DEFAULT_PHONE_COUNTRY.dial})`

export type ParsedPhone = {
  country: PhoneCountry
  /** Digits only, no leading 0 */
  local: string
}

function countryByDial(dial: string): PhoneCountry | undefined {
  return PHONE_COUNTRIES.find((c) => c.dial === dial)
}

/** Longest dial match first so +251 wins over +1. */
const DIALS_LONGEST_FIRST = [...PHONE_COUNTRIES].sort((a, b) => b.dial.length - a.dial.length)

/**
 * Split a stored value into country + local digits.
 * Bare local numbers (9 digits or 0 + 9) default to Ethiopia.
 */
export function parsePhone(value: string): ParsedPhone {
  const digits = (value || '').replace(/\D/g, '')
  if (!digits) {
    return { country: DEFAULT_PHONE_COUNTRY, local: '' }
  }

  for (const country of DIALS_LONGEST_FIRST) {
    if (digits.startsWith(country.dial) && digits.length > country.dial.length) {
      return { country, local: digits.slice(country.dial.length).replace(/^0+/, '') }
    }
  }

  // Local Ethiopian-style: 09XXXXXXXX or 9XXXXXXXX (and similar bare locals)
  let local = digits
  if (local.startsWith('0') && local.length === DEFAULT_PHONE_COUNTRY.localLength + 1) {
    local = local.slice(1)
  }
  return { country: DEFAULT_PHONE_COUNTRY, local }
}

/** Build E.164-ish storage form: +251912345678 */
export function formatPhone(country: PhoneCountry, localDigits: string): string {
  const local = localDigits.replace(/\D/g, '').replace(/^0+/, '')
  if (!local) return ''
  return `+${country.dial}${local}`
}

export function isValidPhone(value: string): boolean {
  const trimmed = (value || '').trim()
  if (!trimmed) return false
  if (!/^[\d\s+-]+$/.test(trimmed)) return false

  const { country, local } = parsePhone(trimmed)
  // Any starting digit (7, 9, …) — only length matters for the selected country
  return /^\d+$/.test(local) && local.length === country.localLength
}

export function phoneError(value: string, label = 'Phone number'): string | null {
  const trimmed = (value || '').trim()
  if (!trimmed) return null
  if (isValidPhone(trimmed)) return null
  const { country } = parsePhone(trimmed)
  return `${label}: enter ${country.localLength} digits after +${country.dial} (e.g. 7XXXXXXXX or 9XXXXXXXX for Ethiopia)`
}

/** @deprecated use isValidPhone */
export const isValidEthiopianPhone = isValidPhone
/** @deprecated use phoneError */
export const ethiopianPhoneError = phoneError
/** @deprecated use PHONE_EXAMPLE */
export const ETHIOPIAN_PHONE_EXAMPLE = PHONE_EXAMPLE
