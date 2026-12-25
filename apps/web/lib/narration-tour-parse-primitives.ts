export type JsonRecord = Record<string, unknown>

export function asRecord(value: unknown): JsonRecord | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : undefined
}

export function isText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length <= max
}

export function isNum(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

export function stringArray(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) return undefined
  return value as string[]
}

export function intArray(value: unknown): number[] | undefined {
  if (!Array.isArray(value) || !value.every(isNonNegativeInt)) return undefined
  return value as number[]
}

export function parseList<T>(value: unknown, parse: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined
  const output: T[] = []
  for (const item of value) {
    const parsed = parse(item)
    if (!parsed) return undefined
    output.push(parsed)
  }
  return output
}
