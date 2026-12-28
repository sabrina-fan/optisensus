export type Cny = { readonly currency: 'CNY'; readonly amount: string }

const amountPattern = /^(0|[1-9][0-9]{0,11})(?:\.([0-9]{1,6}))?$/u
const scale = 1_000_000n
const maxMicros = 999_999_999_999_999_999n

function isCny(value: object): value is Cny {
  const keys = Object.keys(value)
  return (
    keys.length === 2 &&
    keys.includes('currency') &&
    keys.includes('amount') &&
    'currency' in value &&
    value.currency === 'CNY' &&
    'amount' in value &&
    typeof value.amount === 'string'
  )
}

export function parseCny(value: unknown): bigint {
  if (typeof value !== 'object' || value === null || Array.isArray(value) || !isCny(value))
    throw new RangeError('Invalid CNY amount')
  const match = amountPattern.exec(value.amount)
  if (!match) throw new RangeError('Invalid CNY decimal')
  return BigInt(match[1]!) * scale + BigInt((match[2] ?? '').padEnd(6, '0'))
}

export function formatCny(micros: bigint): Cny {
  if (typeof micros !== 'bigint' || micros < 0n || micros > maxMicros)
    throw new RangeError('CNY out of range')
  return { currency: 'CNY', amount: `${micros / scale}.${String(micros % scale).padStart(6, '0')}` }
}

export function formatCnyDelta(micros: bigint): Cny {
  if (micros >= 0n) return formatCny(micros)
  return { currency: 'CNY', amount: '-' + formatCny(-micros).amount }
}

// undefined means absent on this protocol version. Explicit null means unknown.
export function readCnyMicros(cny: unknown, legacy: unknown): bigint | null {
  const current = cny === undefined || cny === null ? null : parseCny(cny)
  if (legacy === undefined) return current
  const previous = parseLegacy(legacy)
  if (cny !== undefined && previous !== current) throw new RangeError('Conflicting CNY amounts')
  return previous
}

function parseLegacy(value: unknown): bigint | null {
  if (value === null) return null
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new RangeError('Invalid legacy micros')
  return BigInt(value)
}
