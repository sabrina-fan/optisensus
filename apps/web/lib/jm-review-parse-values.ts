export function isText(value: unknown): value is string {
  return typeof value === 'string'
}

export function isNonEmptyText(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export function isNonNegativeNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0
}

export function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1
}

export function isNullableTextValue(value: unknown): value is string | null {
  return value === null || isNonEmptyText(value)
}

export function isNullablePositiveInt(value: unknown): value is number | null {
  return value === null || isPositiveInt(value)
}

export function listOf<T>(value: unknown, parse: (item: unknown) => T | undefined): T[] | undefined {
  if (!Array.isArray(value)) return undefined
  const result: T[] = []
  for (const item of value) {
    const parsed = parse(item)
    if (parsed === undefined) return undefined
    result.push(parsed)
  }
  return result
}

export function textList(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || !value.every(isText)) return undefined
  return value as string[]
}

export function oneOf<T extends string>(value: unknown, values: readonly T[]): T | undefined {
  return values.find((item) => item === value)
}
