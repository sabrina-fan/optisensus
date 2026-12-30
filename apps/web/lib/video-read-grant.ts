import { asRecord, type JsonRecord } from './identity-client.ts'
import type { VideoReadGrant } from './video-generation-types.ts'

type VideoReadGrantRequest = {
  assetId: string
  versionId: string
  purpose: 'preview' | 'transfer'
}

const grantExpiry = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u
const validGrantPath = /^(?:\/(?!\/)|https?:\/\/[^/?@])/iu
const grantUrlCredentials = /^https?:\/\/[^/?]*@/iu
const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]'])

function validGrantExpiry(value: unknown): value is string {
  if (typeof value !== 'string' || !grantExpiry.test(value)) return false
  const day = value.slice(0, 10)
  return Date.parse(value) > Date.now() && new Date(day).toISOString().startsWith(day)
}

function grantUrlCandidate(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    !/[\s\\#\p{Cc}]/u.test(value) &&
    validGrantPath.test(value) &&
    URL.canParse(value, globalThis.location?.origin)
  )
}

function validGrantCredentials(url: URL, value: string): boolean {
  return !url.username && !url.password && !grantUrlCredentials.test(value)
}

function validLoopbackGrant(url: URL): boolean {
  return (
    url.protocol === 'http:' &&
    globalThis.location?.protocol === 'http:' &&
    (url.origin === globalThis.location.origin ||
      (loopbackHosts.has(globalThis.location.hostname) && loopbackHosts.has(url.hostname)))
  )
}

function validGrantUrl(value: unknown): value is string {
  if (!grantUrlCandidate(value)) return false
  const url = new URL(value, globalThis.location?.origin)
  if (!validGrantCredentials(url, value)) return false
  return url.protocol === 'https:' || validLoopbackGrant(url)
}

function validGrantIdentity(grant: JsonRecord, expected: VideoReadGrantRequest): boolean {
  if (!expected.assetId.trim() || !expected.versionId.trim()) return false
  if (grant.versionId !== expected.versionId || grant.purpose !== expected.purpose) return false
  if (grant.method !== 'GET') return false
  return grant.assetId === undefined || grant.assetId === expected.assetId
}

export function validVideoReadGrant(
  value: unknown,
  expected: VideoReadGrantRequest,
): value is VideoReadGrant {
  const grant = asRecord(value)
  return (
    !!grant &&
    validGrantIdentity(grant, expected) &&
    validGrantExpiry(grant.expiresAt) &&
    validGrantUrl(grant.url)
  )
}
