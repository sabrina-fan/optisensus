import { digestOf } from '../src/popost/canonical.ts'
import assert from 'node:assert/strict'
import type { DubRequest } from '../src/popost/dub-gateway.ts'
import type { ModelGatewayApi } from '../src/platform-gateway-types.ts'
import type { ModelInvocationView, ModelAuthorizationView } from '../src/mp-005-views.ts'
import { isRecord } from '../src/mp-005-contract-base.ts'
import { setImmediate as flush } from 'node:timers/promises'
import type { TestContext } from 'node:test'

const sample = { assetVersionId: 'video', digest: 'a'.repeat(64), mediaType: 'video/mp4' }
export const segments = [
  { startMs: 250, endMs: 1120 },
  { startMs: 1050, endMs: 2880 },
]
type FixtureOrder = ModelInvocationView & {
  output: {
    segments?: typeof segments
    tracks?: {
      role: string
      artifact: { platformVersionId: string; digest: string; byteSize: number; mediaType: string }
    }[]
    url?: string
  }
}

function unexpectedCall(): never {
  return assert.fail('unexpected gateway call')
}

function submittedOrder(request: Parameters<ModelGatewayApi['submitInvocation']>[1]): FixtureOrder {
  const tool = request.input.mediaTool
  assert.ok(isRecord(tool))
  assert.ok(request.expectedModel)
  const output = {
    kind: tool.kind,
    sample: tool.sample,
    durationMs: 6000,
    ...(tool.scene
      ? {
          scene: tool.scene,
          tracks: ['background', 'voice'].map((role, i) => ({
            role,
            artifact: {
              platformVersionId: role,
              digest: String(i).repeat(64),
              byteSize: 12,
              mediaType: 'audio/wav',
            },
          })),
        }
      : { precisionMs: 10, segments }),
  }
  return {
    usageId: null,
    credentialAlias: 'test',
    providerRequestId: null,
    error: null,
    usage: null,
    stream: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    completedAt: '2026-01-01T00:00:00Z',
    ...request,
    inputDigest: digestOf(request.input),
    ...request.expectedModel,
    provider: 'volcengine-mediakit',
    invocationId: 'order',
    cancelRequested: false,
    status: 'succeeded',
    output,
  }
}

function dubRequest(model: ModelGatewayApi): DubRequest {
  return {
    model,
    trace: 'test',
    scope: {
      ownerNamespace: 'owner',
      workspaceId: 'workspace',
      projectId: 'p',
      userId: 'u',
      workbench: 'ic',
    },
    sample,
    trackVersion: 'v1',
    durationMs: 6000,
    hasAudio: true,
    automatic: true,
    volume: 100,
    settings: {
      mode: 'compatible',
      scene: 'Audio',
      align: false,
      vadProfile: 'speech.vad',
      separationProfile: 'audio.separation',
    },
  }
}

export function fixture() {
  const calls: string[] = []
  const saved = new Map<string, FixtureOrder>()
  const auth: ModelAuthorizationView = { authorized: true, state: 'active', expiresAt: null }
  const model: ModelGatewayApi = {
    getInvocation: unexpectedCall,
    cancelInvocation: unexpectedCall,
    getUsageDetail: unexpectedCall,
    listCapabilities: async (_, { purpose = 'missing' }) => [
      {
        purpose,
        displayName: purpose,
        capabilities: [purpose],
        parameters: {},
        rateLimit: null,
        unavailableReason: null,
        profileKey: purpose,
        provider: 'volcengine-mediakit',
        modelId: 'v1',
        configVersion: 1,
        available: true,
        authorization: auth,
      },
    ],
    lookupInvocation: async (_: unknown, key: string) => {
      const order = saved.get(key)
      if (!order) throw Object.assign(new Error(), { code: 'MODEL_INVOCATION_NOT_FOUND' })
      return order
    },
    submitInvocation: async (_, request) => {
      calls.push(request.purpose)
      const invocation = submittedOrder(request)
      saved.set(request.idempotencyKey, invocation)
      return { invocation, replayed: false }
    },
  }
  const input = dubRequest(model)
  return { calls, input, auth, saved }
}

export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

export function asyncOrder(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 })
  const f = fixture()
  const submit = f.input.model.submitInvocation.bind(f.input.model)
  const lookup = f.input.model.lookupInvocation.bind(f.input.model)
  const keys: string[] = []
  const reads: string[] = []
  let order: ModelInvocationView
  f.input.model.lookupInvocation = (caller, key, trace) => {
    keys.push(key)
    return lookup(caller, key, trace)
  }
  f.input.model.submitInvocation = async (...args) => {
    const result = await submit(...args)
    order = result.invocation
    return { ...result, invocation: { ...order, status: 'pending', output: null } }
  }
  f.input.model.getInvocation = async (_, id) => {
    reads.push(id)
    return reads.length === 1 ? { ...order, status: 'running', output: null } : order
  }
  async function advance(ms: number) {
    await flush()
    t.mock.timers.tick(ms)
    await flush()
  }
  return { ...f, advance, keys, reads, receipt: () => order }
}
