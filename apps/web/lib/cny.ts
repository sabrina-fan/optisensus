import { asRecord } from './identity-client.ts'
export type Cny = { currency: 'CNY'; amount: string }

export function parseCnyInput(raw: string): Cny | undefined {
  if (typeof raw !== 'string') return undefined
  const match = /^(0|[1-9][0-9]{0,11})(?:\.([0-9]{1,6}))?$/u.exec(raw)
  if (!match) return undefined
  return { currency: 'CNY', amount: match[1] + '.' + (match[2] ?? '').padEnd(6, '0') }
}

export function decimalFromMicros(value: bigint): string {
  const digits = (value < 0n ? -value : value).toString().padStart(7, '0')
  return (value < 0n ? '-' : '') + digits.slice(0, -6) + '.' + digits.slice(-6)
}

export function cnyFromMicros(value: unknown, delta = false): Cny | undefined {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    Object.is(value, -0) ||
    (!delta && value < 0)
  )
    return undefined
  return { currency: 'CNY', amount: decimalFromMicros(BigInt(value)) }
}

function parseWire(value: unknown, delta: boolean): Cny | undefined {
  const row = asRecord(value)
  if (row?.currency !== 'CNY') return undefined
  const amount = row.amount
  if (typeof amount !== 'string' || !/^-?(?:0|[1-9][0-9]{0,11})\.[0-9]{6}$/u.test(amount)) return undefined
  if (amount.startsWith('-') && (!delta || amount === '-0.000000')) return undefined
  return { currency: 'CNY', amount }
}

// null 表示明确未知，undefined 表示缺字段、非法值或协议冲突。
export function readCny(value: unknown, legacy: unknown, delta = false): Cny | null | undefined {
  if (value === undefined) return legacy === null ? null : cnyFromMicros(legacy, delta)
  if (value === null) return legacy == null ? null : undefined
  const parsed = parseWire(value, delta)
  if (legacy !== undefined && parsed?.amount !== cnyFromMicros(legacy, delta)?.amount) return undefined
  return parsed
}

export function formatCny(value: Cny | null | undefined) {
  if (value === null) return '费用待核对'
  return value ? value.amount + ' 元' : '金额无效'
}
