import { createHash } from 'node:crypto'

const POLICY_FINGERPRINT_NAMESPACE = 'optisensus-policy-fingerprint-v1'

const SENSITIVE_KEY =
  /(secret|credential|password|passwd|token|apikey|authorization|signature|signed|privatekey|cookie)/iu

const ALLOWED_SENSITIVE_NAMES = new Set(['authorizationboundary'])

function normalizedKey(key: string): string {
  return key.replace(/[_-]/gu, '').toLowerCase()
}

function assertSafeKey(key: string): void {
  const normalized = normalizedKey(key)
  if (ALLOWED_SENSITIVE_NAMES.has(normalized)) return
  if (SENSITIVE_KEY.test(normalized)) {
    throw new Error('策略指纹拒绝敏感字段')
  }
}

function canonicalScalar(value: unknown): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value !== 'number') return undefined
  if (!Number.isFinite(value)) throw new TypeError('策略指纹不接受非有限数值')
  return Object.is(value, -0) ? 0 : value
}

function canonicalArray(value: readonly unknown[], depth: number): unknown[] {
  return value.map((item) => canonicalValue(item, depth + 1))
}

function canonicalRecord(value: object, depth: number): Record<string, unknown> {
  const record = value as Record<string, unknown>
  const sorted: Record<string, unknown> = {}
  for (const key of Object.keys(record).sort()) {
    if (record[key] === undefined) continue
    assertSafeKey(key)
    sorted[key] = canonicalValue(record[key], depth + 1)
  }
  return sorted
}

function canonicalValue(value: unknown, depth: number): unknown {
  if (depth > 32) throw new TypeError('策略指纹输入嵌套过深')
  const scalar = canonicalScalar(value)
  if (scalar !== undefined) return scalar
  if (Array.isArray(value)) return canonicalArray(value, depth)
  if (typeof value === 'object' && value !== null) return canonicalRecord(value, depth)
  throw new TypeError('策略指纹输入必须是可序列化的 JSON 值')
}

export function policyFingerprintOf(input: unknown): string {
  const canonical = JSON.stringify(canonicalValue(input, 0))
  return createHash('sha256').update(`${POLICY_FINGERPRINT_NAMESPACE}\n${canonical}`).digest('hex')
}
