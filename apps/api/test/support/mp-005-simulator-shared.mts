import { SimHttpError } from './mp-005-simulator-types.mts'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function invalidRequest(): never {
  throw new SimHttpError(400, 'INVALID_REQUEST')
}

export function validBoundedInt(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}
