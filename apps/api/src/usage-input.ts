import { isIdentifier } from './access-policy.js'
import { reviewAuditText } from './budget-review-state.js'
import { failure, isRecord } from './task-service-shared.js'

const MAX_AMOUNT = Number.MAX_SAFE_INTEGER

export function exactFields(
  value: unknown,
  allowed: readonly string[],
  required: readonly string[],
): Record<string, unknown> {
  if (!isRecord(value)) failure('INVALID_INPUT')
  const keys = Object.keys(value)
  if (keys.some((key) => !allowed.includes(key))) failure('INVALID_INPUT')
  if (required.some((key) => !Object.hasOwn(value, key))) failure('INVALID_INPUT')
  return value
}

export function identifierOf(value: unknown): string {
  if (typeof value !== 'string' || !isIdentifier(value)) failure('INVALID_INPUT')
  return value
}

export function projectScopeOf(value: unknown): string {
  if (value === '') return ''
  return identifierOf(value)
}

export function integerOf(value: unknown, min: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > MAX_AMOUNT) {
    failure('INVALID_INPUT')
  }
  return value
}

export function auditTextOf(value: unknown, maxLength: number): string {
  const text = reviewAuditText(value, maxLength)
  if (text === null) failure('INVALID_INPUT')
  return text
}
