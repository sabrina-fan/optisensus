export type Cny = { readonly currency: 'CNY'; readonly amount: string }

const amountPattern = /^(0|[1-9][0-9]{0,11})(?:\.([0-9]{1,6}))?$/u
const scale = 1_000_000n
const maxMicros = 999_999_999_999_999_999n

export function parseCny(value: unknown): bigint {
  if (
    typeof value !== 'object' ||
    value === null ||
    Array.isArray(value) ||
    Object.keys(value).length !== 2 ||
    !('currency' in value) ||
    value.currency !== 'CNY' ||
    !('amount' in value) ||
    typeof value.amount !== 'string' ||
    !Object.hasOwn(value, 'currency') ||
    !Object.hasOwn(value, 'amount')
  )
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
  if (legacy !== null && (typeof legacy !== 'number' || !Number.isSafeInteger(legacy) || legacy < 0)) {
    throw new RangeError('Invalid legacy micros')
  }
  const previous = legacy === null ? null : BigInt(legacy)
  if (cny !== undefined && previous !== current) throw new RangeError('Conflicting CNY amounts')
  return previous
}
