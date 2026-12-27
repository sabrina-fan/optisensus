import type { Row } from './mp-003-simulator-types.mts'

const LOOPBACK_HTTP = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//u

function normalizeString(value: string): string {
  return LOOPBACK_HTTP.test(value) ? value.replace(/^http:/u, 'https:') : value
}

function isRecord(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeValue(value: unknown): unknown {
  if (typeof value === 'string') return normalizeString(value)
  if (Array.isArray(value)) return value.map(normalizeValue)
  if (!isRecord(value)) return value
  const result: Row = {}
  for (const [key, entry] of Object.entries(value)) result[key] = normalizeValue(entry)
  return result
}

export function normalizedForValidation(value: unknown, allowLoopbackHttpGrants: boolean): unknown {
  if (!allowLoopbackHttpGrants) return value
  return normalizeValue(value)
}

export function localGrant(raw: string) {
  if (!/^https?:\/\/127\.0\.0\.1:\d+\/v1\/cos\/grants\/gstub_[\w-]+\?sig=gstub_[\w-]+$/u.test(raw))
    throw new Error('SIMULATED_GRANT_INVALID')
  return raw.replace(/^https:/u, 'http:')
}

// The formal trim client accepts only HTTPS. Only the test storage stub is mapped back to HTTP.
export function simulatorContractGrant(raw: string) {
  return localGrant(raw).replace(/^http:/u, 'https:')
}
