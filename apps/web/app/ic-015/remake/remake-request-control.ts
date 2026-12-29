import type { RemakeFailure } from '../../../lib/remake-types.ts'

const WRITE_DENIED_CODES = new Set([
  'ROLE_FORBIDDEN',
  'WORKBENCH_FORBIDDEN',
  'PROJECT_FORBIDDEN',
  'REMAKE_WORKBENCH_FORBIDDEN',
])

function randomSuffix(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID().slice(0, 8)
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export type RequestKeyVault = {
  acquire(prefix: string, fingerprint: string): string
  release(fingerprint: string): void
  clear(): void
}

/** Keeps one idempotency key per pending request fingerprint until a response is received. */
export function createRequestKeyVault(): RequestKeyVault {
  const pending = new Map<string, string>()
  return {
    acquire(prefix, fingerprint) {
      const existing = pending.get(fingerprint)
      if (existing !== undefined) return existing
      const key = `${prefix}-${randomSuffix()}`
      pending.set(fingerprint, key)
      if (pending.size > 16) {
        const oldest = pending.keys().next().value
        if (oldest !== undefined) pending.delete(oldest)
      }
      return key
    },
    release(fingerprint) {
      pending.delete(fingerprint)
    },
    clear() {
      pending.clear()
    },
  }
}

export function requestFingerprint(value: unknown): string {
  return JSON.stringify(value)
}

export function isWriteDenied(failure: RemakeFailure): boolean {
  return failure.status === 403 && WRITE_DENIED_CODES.has(failure.code)
}

export function unexpectedFailure(prefix: string, error: unknown): RemakeFailure {
  return {
    status: 0,
    code: 'REMAKE_REQUEST_FAILED',
    message: `${prefix}${error instanceof Error && error.message ? error.message : '请求异常，请稍后重试'}`,
  }
}
