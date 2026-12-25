import type { AnimationImageType } from './types.ts'

type RecordValue = Record<string, unknown>

export const IDENTITY_FIELDS: readonly string[] = [
  'actorId',
  'role',
  'workspaceId',
  'ownerNamespace',
  'projectId',
  'workbench',
  'userId',
  'clientId',
  'tenantId',
  'namespace',
  'environment',
]

export function recordOf(value: unknown): RecordValue | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined
}

export function exactRecord(value: unknown, keys: readonly string[]): RecordValue | undefined {
  const record = recordOf(value)
  if (!record) return undefined
  const names = Object.keys(record)
  if (names.length !== keys.length) return undefined
  return keys.every((key) => names.includes(key)) ? record : undefined
}

export function nonEmptyText(value: unknown, max = 255): string | undefined {
  return typeof value === 'string' && value.length > 0 && value.length <= max && value.trim().length > 0
    ? value
    : undefined
}

export function identifierOf(value: unknown): string | undefined {
  return typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/u.test(value) ? value : undefined
}

export function integerOf(value: unknown, min: number, max: number): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
    ? value
    : undefined
}

export function sha256Of(value: unknown): string | undefined {
  return typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value) ? value : undefined
}

export function normalizedContentType(value: string): string {
  return value.split(';', 1)[0]!.trim().toLowerCase()
}

export function animationImageType(value: unknown): AnimationImageType | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = normalizedContentType(value)
  return normalized === 'image/png' || normalized === 'image/jpeg' ? normalized : undefined
}

export function animationInputPath(type: AnimationImageType): string {
  return type === 'image/png' ? 'input/source.png' : 'input/source.jpg'
}

export function hasForbiddenTitleChar(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f || char === '<' || char === '>') return true
  }
  return false
}
