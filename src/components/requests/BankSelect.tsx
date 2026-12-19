import { useState } from 'react'
import clsx from 'clsx'
import { Building2 } from 'lucide-react'
import { CustomSelect } from '@/components/ui/CustomSelect'
import {
  ETHIOPIAN_BANKS,
  OTHER_BANK_ID,
  matchBank,
  type EthiopianBank,
} from '@/lib/ethiopianBanks'

const inputClass =
  'focus-ring w-full rounded-2xl border bg-[var(--canvas)] px-4 py-3 text-sm text-[var(--ink)] placeholder:text-slate-400 transition-colors focus:border-[var(--ink)] focus:bg-white'

export function BankLogo({
  bank,
  size = 22,
}: {
  bank: EthiopianBank | null
  size?: number
}) {
  const [failed, setFailed] = useState(false)
  if (!bank) {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center rounded-md bg-[var(--canvas)] text-slate-500"
        style={{ width: size, height: size }}
      >
        <Building2 size={Math.round(size * 0.7)} />
      </span>
    )
  }
  if (!bank.logoSrc || failed) {
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center rounded-md text-[10px] font-bold text-white"
        style={{ width: size, height: size, background: bank.markBg }}
      >
        {bank.mark}
      </span>
    )
  }
  return (
    <img
      src={bank.logoSrc}
      alt=""
      width={size}
      height={size}
      className="shrink-0 rounded-md object-contain"
      style={{ width: size, height: size }}
      onError={() => setFailed(true)}
    />
  )
}

export function BankSelect({
  id,
  value,
  onChange,
  invalid = false,
  'aria-label': ariaLabel,
}: {
  id?: string
  value: string
  onChange: (bankName: string) => void
  invalid?: boolean
  'aria-label'?: string
}) {
  const matched = matchBank(value)
  const isOther = !!value.trim() && !matched
  const [otherMode, setOtherMode] = useState(isOther)
  const selectValue = matched?.id ?? (otherMode || isOther ? OTHER_BANK_ID : '')

  return (
    <div className="space-y-2">
      <CustomSelect
        id={id}
        value={selectValue}
        onChange={(next) => {
          if (next === OTHER_BANK_ID) {
            setOtherMode(true)
            if (matched) onChange('')
            return
          }
          setOtherMode(false)
          const bank = ETHIOPIAN_BANKS.find((row) => row.id === next)
          onChange(bank?.name ?? '')
        }}
        placeholder="Select bank"
        ariaLabel={ariaLabel}
        listClassName="max-h-72"
        buttonClassName={clsx(invalid && 'border-[var(--accent)]')}
        options={[
          ...ETHIOPIAN_BANKS.map((bank) => ({
            value: bank.id,
            label: bank.name,
            icon: <BankLogo bank={bank} />,
          })),
          {
            value: OTHER_BANK_ID,
            label: 'Other',
            icon: <BankLogo bank={null} />,
          },
        ]}
      />
      {(otherMode || isOther) && (
        <input
          value={matched ? '' : value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Type the bank name"
          aria-label={ariaLabel ? `${ariaLabel} (other)` : 'Other bank name'}
          className={clsx(inputClass, invalid ? 'border-[var(--accent)]' : 'border-transparent')}
        />
      )}
    </div>
  )
}
