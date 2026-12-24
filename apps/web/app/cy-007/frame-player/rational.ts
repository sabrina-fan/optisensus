import type { Rational, RationalInput } from './positioning-types.ts'

const ZERO = 0n

function abs(value: bigint): bigint {
  return value < ZERO ? -value : value
}

function gcd(left: bigint, right: bigint): bigint {
  let a = abs(left)
  let b = abs(right)
  while (b !== ZERO) {
    const next = a % b
    a = b
    b = next
  }
  return a === ZERO ? 1n : a
}

export function normalize(n: bigint, d: bigint): Rational {
  if (d === ZERO) throw new RangeError('分母不能为 0')
  const sign = d < ZERO ? -1n : 1n
  const divisor = gcd(n, d)
  return { n: (n * sign) / divisor, d: (d * sign) / divisor }
}

function inputText(input: RationalInput): string {
  if (typeof input !== 'number') return input.trim()
  return Number.isFinite(input) ? String(input) : ''
}

function parseFraction(text: string): Rational | null {
  const fraction = /^([+-]?\d+)\/([+-]?\d+)$/.exec(text)
  if (!fraction) return null
  const n = BigInt(fraction[1]!)
  const d = BigInt(fraction[2]!)
  if (d === ZERO) throw new RangeError('分母不能为 0')
  return normalize(n, d)
}

function fractionBits(sign: string, integer: string, fractionDigits: string, exponent: number): Rational {
  const negative = sign === '-'
  const digits = BigInt(`${integer}${fractionDigits}`)
  let numerator = negative ? -digits : digits
  let denominator = 10n ** BigInt(fractionDigits.length)
  if (exponent > 0) numerator *= 10n ** BigInt(exponent)
  else if (exponent < 0) denominator *= 10n ** BigInt(-exponent)
  return normalize(numerator, denominator)
}

function parseDecimal(text: string): Rational {
  const decimal = /^([+-]?)(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/.exec(text)
  if (!decimal) throw new RangeError(`无法解析时间点: ${text}`)
  const exponent = Number(decimal[4] ?? '0')
  if (!Number.isSafeInteger(exponent) || Math.abs(exponent) > 400) {
    throw new RangeError(`指数超出范围: ${text}`)
  }
  return fractionBits(decimal[1] ?? '', decimal[2] ?? '0', decimal[3] ?? '', exponent)
}

export function parseRational(input: RationalInput): Rational {
  const text = inputText(input)
  if (text === '') throw new RangeError('时间点不能为空')
  return parseFraction(text) ?? parseDecimal(text)
}

export function formatRational(value: Rational): string {
  return value.d === 1n ? String(value.n) : `${value.n}/${value.d}`
}

export function multiply(value: Rational, factor: bigint): Rational {
  return normalize(value.n * factor, value.d)
}

export function add(left: Rational, right: Rational): Rational {
  return normalize(left.n * right.d + right.n * left.d, left.d * right.d)
}

export function subtract(left: Rational, right: Rational): Rational {
  return normalize(left.n * right.d - right.n * left.d, left.d * right.d)
}

export function compare(left: Rational, right: Rational): number {
  const l = left.n * right.d
  const r = right.n * left.d
  return l < r ? -1 : l > r ? 1 : 0
}

export function rationalToNumber(input: RationalInput): number {
  const value = parseRational(input)
  const result = Number(value.n) / Number(value.d)
  if (!Number.isFinite(result)) throw new RangeError('时间点超出数值范围')
  return result
}

export function formatFixed(value: Rational, digits: number): string {
  if (!Number.isInteger(digits) || digits < 0) throw new RangeError('小数位数无效')
  const negative = value.n < ZERO
  const absolute = negative ? -value.n : value.n
  const scale = 10n ** BigInt(digits)
  let quotient = (absolute * scale) / value.d
  const remainder = (absolute * scale) % value.d
  if (remainder * 2n >= value.d) quotient += 1n
  const sign = negative && quotient !== ZERO ? '-' : ''
  if (digits === 0) return `${sign}${quotient}`
  const padded = String(quotient).padStart(digits + 1, '0')
  const cut = padded.length - digits
  return `${sign}${padded.slice(0, cut)}.${padded.slice(cut)}`
}

export function secondsToPlayerSeconds(seconds: RationalInput): string {
  return formatFixed(parseRational(seconds), 3)
}

export function formatAttachmentLabel(seconds: Rational, filename: string): string {
  return `${formatFixed(seconds, 2)}s · ${filename}`
}

export function attachmentLabelFor(seconds: RationalInput, filename: string): string {
  return formatAttachmentLabel(parseRational(seconds), filename)
}

export function ticksToMs(ticks: number, timeBase: { num: number; den: number }): Rational {
  return normalize(BigInt(ticks) * BigInt(timeBase.num) * 1000n, BigInt(timeBase.den))
}
