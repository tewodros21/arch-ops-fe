import { useState, type InputHTMLAttributes } from 'react'
import clsx from 'clsx'
import { Search } from 'lucide-react'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'placeholder'> & {
  value: string
  onValueChange: (value: string) => void
  hint: string
  /** Outer width / flex classes for the field shell. */
  className?: string
  inputClassName?: string
  /** `field` = filter-bar style; `bare` = sits inside an existing search shell (topbar). */
  variant?: 'field' | 'bare'
  /** Scroll the hint when the field is too narrow. Off for wide topbar search. */
  marquee?: boolean
}

/**
 * Search field with an optional scrolling hint when empty,
 * so long placeholders stay readable in tight filter rows.
 */
export function MarqueeSearchInput({
  value,
  onValueChange,
  hint,
  className,
  inputClassName,
  variant = 'field',
  marquee = true,
  ...rest
}: Props) {
  const [focused, setFocused] = useState(false)
  const showMarquee = marquee && !value && !focused

  return (
    <label className={clsx('relative block min-w-0', variant === 'field' && 'shrink-0', className)}>
      {marquee ? <span className="sr-only">{hint}</span> : null}
      <Search
        size={variant === 'bare' ? 18 : 15}
        strokeWidth={variant === 'bare' ? 1.75 : 2}
        className={clsx(
          'pointer-events-none absolute top-1/2 z-[1] -translate-y-1/2',
          variant === 'bare' ? 'left-4 text-[var(--ink)]' : 'left-3 text-slate-400',
        )}
      />
      <input
        {...rest}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        onFocus={(e) => {
          setFocused(true)
          rest.onFocus?.(e)
        }}
        onBlur={(e) => {
          setFocused(false)
          rest.onBlur?.(e)
        }}
        placeholder={marquee ? '' : hint}
        className={clsx(
          'w-full outline-none',
          variant === 'field' && 'field h-11 !bg-[var(--canvas)] !py-0 pl-9 pr-3',
          variant === 'bare' && 'h-full bg-transparent py-0 pl-11 pr-3 text-sm text-[var(--ink)] placeholder:text-slate-400',
          inputClassName,
        )}
      />
      {showMarquee ? (
        <span
          aria-hidden
          className={clsx(
            'pointer-events-none absolute inset-y-0 right-2 flex items-center overflow-hidden',
            variant === 'bare' ? 'left-11' : 'left-9',
          )}
        >
          <span className="search-hint-track inline-flex w-max gap-10 whitespace-nowrap text-sm text-slate-400">
            <span>{hint}</span>
            <span>{hint}</span>
          </span>
        </span>
      ) : null}
    </label>
  )
}
