import { useMemo } from 'react'
import clsx from 'clsx'
import {
  DEFAULT_PHONE_COUNTRY,
  formatPhone,
  parsePhone,
  PHONE_COUNTRIES,
  type PhoneCountry,
} from '@/lib/phone'

/**
 * Country dial dropdown (Ethiopia +251 by default) + local number input.
 * Stored value is +{dial}{localDigits}, e.g. +251912345678.
 */
export function PhoneField({
  id,
  value,
  onChange,
  invalid = false,
  placeholder,
  'aria-label': ariaLabel,
  className,
}: {
  id?: string
  value: string
  onChange: (next: string) => void
  invalid?: boolean
  placeholder?: string
  'aria-label'?: string
  className?: string
}) {
  const parsed = useMemo(() => parsePhone(value), [value])
  const country = parsed.country
  const local = parsed.local

  function setCountry(next: PhoneCountry) {
    onChange(formatPhone(next, local.slice(0, next.localLength)))
  }

  function setLocal(raw: string) {
    const digits = raw.replace(/\D/g, '').slice(0, country.localLength)
    onChange(formatPhone(country, digits))
  }

  const border = invalid ? 'border-[var(--accent)]' : 'border-transparent'

  return (
    <div
      className={clsx(
        'flex min-w-0 items-stretch overflow-hidden rounded-2xl border bg-[var(--canvas)]',
        border,
        className,
      )}
    >
      <label className="sr-only" htmlFor={id ? `${id}-country` : undefined}>
        Country code
      </label>
      <select
        id={id ? `${id}-country` : undefined}
        value={country.code}
        onChange={(e) => {
          const next = PHONE_COUNTRIES.find((c) => c.code === e.target.value) ?? DEFAULT_PHONE_COUNTRY
          setCountry(next)
        }}
        className="max-w-[9.5rem] shrink-0 border-0 border-r border-black/10 bg-transparent py-2.5 pr-2 pl-3 text-sm font-semibold text-[var(--ink)] outline-none"
        aria-label="Country code"
      >
        {PHONE_COUNTRIES.map((c) => (
          <option key={c.code} value={c.code}>
            {c.name} +{c.dial}
          </option>
        ))}
      </select>
      <input
        id={id}
        type="tel"
        inputMode="numeric"
        autoComplete="tel-national"
        value={local}
        onChange={(e) => setLocal(e.target.value)}
        placeholder={placeholder ?? 'Phone number'}
        aria-label={ariaLabel ?? 'Phone number'}
        maxLength={country.localLength}
        className="min-w-0 flex-1 border-0 bg-transparent py-2.5 px-3 text-sm font-semibold text-[var(--ink)] outline-none placeholder:font-normal placeholder:text-slate-400"
      />
    </div>
  )
}
