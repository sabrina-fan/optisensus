import assert from 'node:assert/strict'
import { PlatformMediaClient } from '../../src/mp-003-client.ts'
import type { ProbeRequestV3, ReadGrantV3 } from '../../src/mp-003-contract.ts'
import {
  probeMediaSource,
  type MediaPrimitiveCaller,
  type MediaPrimitiveFailure,
  type MediaPrimitiveFound,
  type MediaPrimitiveSource,
  type MediaProbeResult,
  type MediaReadGrantIssuer,
  type MediaReadGrantRecord,
  type ProbeMediaSourceInput,
} from '../../src/media-primitives.ts'
import type { Mp003Simulator } from './mp-003-simulator.mts'
import { clientFor } from './mp003-v3-fixtures.mts'

export const CALLER: MediaPrimitiveCaller = { ownerNamespace: 'wb:test', actorId: 'user-1' }
export const TRACE = 'trace-media-primitive-1'

export function contextOf(overrides: Record<string, string> = {}) {
  return {
    clientId: 'example-app',
    environment: 'test',
    tenantId: 'tenant-1',
    namespace: CALLER.ownerNamespace,
    actorId: CALLER.actorId,
    traceId: TRACE,
    ...overrides,
  }
}

export function sourceOf(overrides: Partial<MediaPrimitiveSource> = {}): MediaPrimitiveSource {
  return {
    assetVersionId: 'av_probe_1',
    ownerNamespace: CALLER.ownerNamespace,
    sha256: 'a'.repeat(64),
    byteSize: 1024,
    objectVersion: 'av_probe_1',
    ...overrides,
  }
}

export type IssuerOptions = {
  readonly url?: string
  readonly expiresAt?: string
  readonly versionId?: string
  readonly method?: string
  readonly purpose?: string
  readonly error?: unknown
}

export type RecordingIssuer = MediaReadGrantIssuer & {
  readonly calls: Array<{ readonly versionId: string; readonly purpose: string }>
}

export function issuerOf(options: IssuerOptions = {}): RecordingIssuer {
  const calls: Array<{ readonly versionId: string; readonly purpose: string }> = []
  return {
    calls,
    async issueReadGrant(_caller, versionId, purpose): Promise<MediaReadGrantRecord> {
      calls.push({ versionId, purpose })
      if (options.error !== undefined) throw options.error
      return {
        grantId: 'grant_1',
        url: options.url ?? 'http://127.0.0.1:9/synthetic-source?token=redacted-token',
        method: options.method ?? 'GET',
        expiresAt: options.expiresAt ?? new Date(Date.now() + 60_000).toISOString(),
        purpose: options.purpose ?? purpose,
        versionId: options.versionId ?? versionId,
      }
    },
  }
}

function hangingFetch(): typeof fetch {
  return ((_input: unknown, init?: RequestInit) => {
    const signal = init?.signal
    return new Promise<Response>((_resolve, reject) => {
      const abort = () => reject(signal?.reason ?? new DOMException('Aborted', 'AbortError'))
      if (signal?.aborted) {
        abort()
        return
      }
      signal?.addEventListener('abort', abort, { once: true })
    })
  }) as typeof fetch
}

export function hangingClient(timeoutMs = 5_000): PlatformMediaClient {
  return new PlatformMediaClient({
    baseUrl: 'http://127.0.0.1:9',
    timeoutMs,
    authorization: () => 'synthetic-service-token',
    fetch: hangingFetch(),
  })
}

export function spyProbeClient(onCall: () => void = () => undefined) {
  return {
    async probeMediaV3(_request: ProbeRequestV3) {
      onCall()
      return { kind: 'error' as const, status: null, code: 'UNAVAILABLE', retryable: true as const }
    },
  }
}

export function simulatorCall(simulator: Mp003Simulator, overrides: Partial<ProbeMediaSourceInput> = {}) {
  return probeMediaSource({
    platform: issuerOf(),
    media: clientFor(simulator, CALLER.ownerNamespace),
    caller: CALLER,
    context: contextOf(),
    source: sourceOf(),
    purpose: 'transfer',
    requireHttpsGrant: false,
    ...overrides,
  })
}

export function assertFound(result: MediaProbeResult): MediaPrimitiveFound {
  assert.equal(result.kind, 'found', JSON.stringify(result))
  if (result.kind !== 'found') throw new Error('expected found probe result')
  return result
}

export function assertError(result: MediaProbeResult, code: string, reason?: string): MediaPrimitiveFailure {
  assert.equal(result.kind, 'error', JSON.stringify(result))
  if (result.kind !== 'error') throw new Error('expected error probe result')
  assert.equal(result.code, code)
  if (reason !== undefined) assert.equal(result.reason, reason)
  return result
}

export function probeBody(requests: Array<{ path: string; body: unknown }>): Record<string, unknown> {
  const probe = requests.find((entry) => entry.path === '/v3/media/probe')
  assert.ok(probe, '应发送一次 /v3/media/probe')
  return probe.body as Record<string, unknown>
}

export function grantOf(overrides: Partial<ReadGrantV3> = {}): ReadGrantV3 {
  return {
    role: 'source',
    url: 'https://synthetic.local/source',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    sha256: sourceOf().sha256,
    byteSize: sourceOf().byteSize,
    objectVersion: sourceOf().objectVersion ?? sourceOf().assetVersionId,
    ...overrides,
  }
}

export async function assertInvalidOverride(
  simulator: Mp003Simulator,
  override: Parameters<Mp003Simulator['setProbeOverride']>[0],
  reason: string,
  status: number | null = null,
): Promise<void> {
  simulator.setProbeOverride(override)
  try {
    const invalid = assertError(await simulatorCall(simulator), 'MEDIA_PROBE_INVALID', reason)
    assert.equal(invalid.status, status)
    assert.equal(invalid.retryable, false)
  } finally {
    simulator.setProbeOverride(undefined)
  }
}
