import { deferred } from '../support/worker-platform-proxy.mts'
import assert from 'node:assert/strict'
import type { ModelGatewayApi } from '../../src/platform-gateway-types.ts'
import type { ModelInvocationView } from '../../src/mp-005-views.ts'
import type { Interval } from '../../src/popost/dub-gateway.ts'
import { digestOf } from '../../src/popost/canonical.ts'

export const settings = {
  mode: 'compatible',
  scene: 'Audio',
  align: false,
  vadProfile: 'vad',
  separationProfile: null,
  sourceVersionId: 'source',
  volume: 100,
} as const

export function orderFor(digest: string, segments: Interval[], delivery?: Promise<void>) {
  const sample = { assetVersionId: 'source', digest, mediaType: 'audio/wav' }
  const kind = 'detect-voice-activity'
  const provider = 'volcengine-mediakit'
  const timestamp = '2026-01-01T00:00:00Z'
  const submissions: string[] = []
  const cancellations: string[] = []
  const accepted = deferred()
  const orders = new Map<string, ModelInvocationView>()
  const unexpected = (): never => assert.fail('unexpected gateway call')
  const model: ModelGatewayApi = {
    listCapabilities: async () => [
      {
        purpose: 'speech.vad',
        displayName: 'VAD',
        capabilities: ['speech.vad'],
        parameters: {},
        rateLimit: null,
        unavailableReason: null,
        profileKey: 'vad',
        provider,
        modelId: kind,
        configVersion: 1,
        available: true,
        authorization: { state: 'active', authorized: true, expiresAt: null },
      },
    ],
    getInvocation: unexpected,
    cancelInvocation: async (_, id) => {
      cancellations.push(id)
      return unexpected()
    },
    getUsageDetail: unexpected,
    lookupInvocation: async (_, key) => {
      const view = orders.get(key)
      if (!view) throw Object.assign(new Error(), { code: 'MODEL_INVOCATION_NOT_FOUND', status: 404 })
      return structuredClone(view)
    },
    submitInvocation: async (_, request) => {
      submissions.push(request.idempotencyKey)
      assert.deepEqual(request.input, { mediaTool: { kind, sample } })
      const invocation: ModelInvocationView = {
        ...request,
        modelId: kind,
        configVersion: 1,
        provider,
        inputDigest: digestOf(request.input),
        invocationId: 'vad-1',
        usageId: 'usage-1',
        providerRequestId: 'provider-1',
        credentialAlias: 'offline',
        cancelRequested: false,
        error: null,
        usage: null,
        stream: null,
        createdAt: timestamp,
        updatedAt: timestamp,
        completedAt: timestamp,
        status: 'succeeded',
        output: { kind, sample, durationMs: 6000, precisionMs: 10, segments },
      }
      orders.set(request.idempotencyKey, invocation)
      accepted.resolve()
      await delivery
      return { invocation: structuredClone(invocation), replayed: false }
    },
  }
  return { model, sample, submissions, cancellations, accepted: accepted.promise }
}
