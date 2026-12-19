import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import clsx from 'clsx'
import { Check, ChevronDown } from 'lucide-react'

export interface SelectOption<T extends string = string> {
  value: T
  label: string
  description?: string
  icon?: ReactNode
  /** Soft tint for the closed button + menu row (e.g. audit action colors). */
  tone?: { bg: string; fg: string }
}

interface CustomSelectProps<T extends string = string> {
  id?: string
  value: T
  onChange: (value: T) => void
  options: SelectOption<T>[]
  placeholder?: string
  ariaLabel?: string
  className?: string
  buttonClassName?: string
  menuClassName?: string
  listClassName?: string
  disabled?: boolean
}

export function CustomSelect<T extends string = string>({
  id,
  value,
  onChange,
  options,
  placeholder = 'Select an option',
  ariaLabel,
  className,
  buttonClassName,
  menuClassName,
  listClassName,
  disabled = false,
}: CustomSelectProps<T>) {
  const [open, setOpen] = useState(false)
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const listboxId = useId()

  const selected = options.find((opt) => opt.value === value)

  useLayoutEffect(() => {
    if (!open || !buttonRef.current) {
      setMenuPos(null)
      return
    }
    function place() {
      const rect = buttonRef.current?.getBoundingClientRect()
      if (!rect) return
      const width = Math.max(rect.width, 192)
      const left = Math.min(rect.left, window.innerWidth - width - 8)
      const gap = 6
      const margin = 8
      const spaceBelow = window.innerHeight - rect.bottom - gap - margin
      const spaceAbove = rect.top - gap - margin
      const openUp = spaceBelow < 220 && spaceAbove > spaceBelow
      const maxHeight = Math.max(140, Math.min(320, openUp ? spaceAbove : spaceBelow))
      const top = openUp
        ? Math.max(margin, rect.top - gap - maxHeight)
        : rect.bottom + gap
      setMenuPos({
        top,
        left: Math.max(margin, left),
        width,
        maxHeight,
      })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    function handleClickOutside(e: MouseEvent) {
      const target = e.target as Node
      if (containerRef.current?.contains(target)) return
      if (menuRef.current?.contains(target)) return
      setOpen(false)
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  const menu =
    open && menuPos
      ? createPortal(
          <div
            ref={menuRef}
            id={listboxId}
            role="listbox"
            tabIndex={-1}
            className={clsx(
              'fixed z-[80] overflow-hidden rounded-2xl border border-black/10 bg-white p-1.5 shadow-[0_16px_36px_rgba(24,20,18,0.14)]',
              menuClassName,
            )}
            style={{ top: menuPos.top, left: menuPos.left, minWidth: menuPos.width, maxHeight: menuPos.maxHeight }}
          >
            <div
              className={clsx('space-y-0.5 overflow-y-auto', listClassName ?? 'max-h-60')}
              style={{ maxHeight: Math.max(120, menuPos.maxHeight - 12) }}
            >
              {options.map((option) => {
                const isSelected = option.value === value
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onChange(option.value)
                      setOpen(false)
                    }}
                    className={clsx(
                      'group flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors',
                      !option.tone &&
                        (isSelected
                          ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                          : 'text-[var(--ink)] hover:bg-[var(--canvas)]'),
                      option.tone && 'font-semibold hover:brightness-[0.97]',
                    )}
                    style={option.tone ? { background: option.tone.bg, color: option.tone.fg } : undefined}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 truncate">
                        {option.icon && <span className="shrink-0">{option.icon}</span>}
                        <span className="truncate">{option.label}</span>
                      </div>
                      {option.description && (
                        <p className="mt-0.5 text-xs font-normal opacity-80">{option.description}</p>
                      )}
                    </div>
                    {isSelected && (
                      <Check size={16} className="shrink-0" style={option.tone ? { color: option.tone.fg } : undefined} />
                    )}
                  </button>
                )
              })}
            </div>
          </div>,
          document.body,
        )
      : null

  return (
    <div ref={containerRef} className={clsx('relative', className)}>
      <button
        ref={buttonRef}
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        onClick={() => setOpen((prev) => !prev)}
        className={clsx(
          'focus-ring flex w-full items-center justify-between gap-2 rounded-2xl border border-black/10 bg-[var(--canvas)] px-4 py-3 text-sm text-[var(--ink)] transition-colors hover:border-black/25 focus:border-[var(--ink)] focus:bg-white disabled:pointer-events-none disabled:opacity-50',
          open && 'border-[var(--ink)] bg-white ring-2 ring-[var(--ink)]/10',
          buttonClassName,
        )}
        style={selected?.tone ? { background: selected.tone.bg, color: selected.tone.fg, borderColor: 'transparent' } : undefined}
      >
        <div className="flex min-w-0 items-center gap-2 truncate">
          {selected?.icon && <span className="shrink-0">{selected.icon}</span>}
          <span className={clsx('truncate', selected?.tone && 'font-semibold', !selected && 'text-slate-400')}>
            {selected ? selected.label : placeholder}
          </span>
        </div>
        <ChevronDown
          size={16}
          className={clsx(
            'shrink-0 transition-transform duration-200',
            selected?.tone ? 'opacity-70' : 'text-slate-400',
            open && !selected?.tone && 'rotate-180 text-[var(--ink)]',
            open && selected?.tone && 'rotate-180',
          )}
          style={selected?.tone ? { color: selected.tone.fg } : undefined}
        />
      </button>
      {menu}
    </div>
  )
}
