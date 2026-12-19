/** Ethiopian bank catalog and local account-format checks. Keep in sync with the API. */

export type EthiopianBank = {
  id: string
  name: string
  aliases: string[]
  /** Exact length when the bank publishes one; otherwise 8–16. */
  accountLength: number | null
  logoSrc: string | null
  mark: string
  markBg: string
}

export const ETHIOPIAN_BANKS: EthiopianBank[] = [
  { id: 'cbe', name: 'Commercial Bank of Ethiopia', aliases: ['cbe', 'commercial bank of ethiopia (cbe)'], accountLength: 13, logoSrc: '/banks/cbe.png', mark: 'CB', markBg: '#1F1143' },
  { id: 'awash', name: 'Awash Bank', aliases: ['awash', 'awash international bank'], accountLength: null, logoSrc: '/banks/awash.png', mark: 'AW', markBg: '#000066' },
  { id: 'abyssinia', name: 'Bank of Abyssinia', aliases: ['abyssinia', 'boa', 'bank of abyssinia'], accountLength: null, logoSrc: '/banks/abyssinia.png', mark: 'BA', markBg: '#212121' },
  { id: 'dashen', name: 'Dashen Bank', aliases: ['dashen'], accountLength: null, logoSrc: '/banks/dashen.png', mark: 'DA', markBg: '#273274' },
  { id: 'cbo', name: 'Cooperative Bank of Oromia', aliases: ['cbo', 'coop bank of oromia'], accountLength: null, logoSrc: '/banks/cbo.svg', mark: 'CO', markBg: '#0B6B3A' },
  { id: 'hibret', name: 'Hibret Bank', aliases: ['hibret', 'united bank'], accountLength: null, logoSrc: '/banks/hibret.png', mark: 'HI', markBg: '#1B4D3E' },
  { id: 'wegagen', name: 'Wegagen Bank', aliases: ['wegagen'], accountLength: null, logoSrc: null, mark: 'WE', markBg: '#0E4D92' },
  { id: 'nib', name: 'Nib International Bank', aliases: ['nib', 'nib bank'], accountLength: null, logoSrc: null, mark: 'NI', markBg: '#8B1E3F' },
  { id: 'oromia', name: 'Oromia Bank', aliases: ['oromia', 'oromia international bank'], accountLength: null, logoSrc: '/banks/oromia.png', mark: 'OR', markBg: '#1F7A3A' },
  { id: 'zemen', name: 'Zemen Bank', aliases: ['zemen'], accountLength: null, logoSrc: '/banks/zemen.png', mark: 'ZE', markBg: '#C2185B' },
  { id: 'bunna', name: 'Bunna Bank', aliases: ['bunna', 'buna', 'buna bank', 'bunna international bank'], accountLength: null, logoSrc: null, mark: 'BU', markBg: '#6B3F1D' },
  { id: 'berhan', name: 'Berhan Bank', aliases: ['berhan', 'birhan', 'birhan bank'], accountLength: null, logoSrc: null, mark: 'BE', markBg: '#B45309' },
]

export const OTHER_BANK_ID = 'other'

function fold(value: string) {
  return value.trim().replace(/\s+/g, ' ').toLowerCase()
}

export function matchBank(bankName: string): EthiopianBank | null {
  const key = fold(bankName)
  if (!key) return null
  return ETHIOPIAN_BANKS.find((bank) => fold(bank.name) === key || bank.aliases.includes(key)) ?? null
}

export function accountDigits(accountNumber: string) {
  return accountNumber.replace(/\D/g, '')
}

export function bankAccountError(bankName: string, accountNumber: string): string | null {
  const raw = accountNumber.trim()
  if (!raw) return null
  if (/[A-Za-z]/.test(raw) || !/^[\d\s+-]+$/.test(raw)) {
    return 'Use digits only for the account number'
  }
  const digits = accountDigits(raw)
  const bank = matchBank(bankName)
  if (bank?.accountLength) {
    if (digits.length !== bank.accountLength) {
      return `${bank.name} account numbers are ${bank.accountLength} digits`
    }
    return null
  }
  if (digits.length < 8 || digits.length > 16) {
    return 'Account numbers should be 8 to 16 digits'
  }
  return null
}

export function holderNameError(holderName: string): string | null {
  const text = holderName.trim().replace(/\s+/g, ' ')
  if (!text) return null
  if (text.length < 2) return 'Enter the account holder name'
  if (!/^[A-Za-z0-9\u1200-\u137F &.,'()/-]+$/.test(text)) {
    return 'Account holder name should use letters'
  }
  return null
}

export function accountHint(bankName: string) {
  const bank = matchBank(bankName)
  if (bank?.accountLength) return `${bank.name} accounts are ${bank.accountLength} digits`
  return 'Usually 8 to 16 digits'
}
