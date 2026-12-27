import { generateKeyPairSync, randomUUID } from 'node:crypto'
import { afterEach, expect, it, vi } from 'vitest'
import { ModelGatewayClient } from '../src/model-gateway.client.ts'
import { SpeechGatewayClient } from '../src/speech-gateway.client.ts'

const platform = { baseUrl: 'https://usage.invalid', timeoutMs: 1000 }
const caller = { ownerNamespace: 'other-space', actorId: 'member' }
const identity = {
  privateKey: generateKeyPairSync('ed25519').privateKey,
  keyId: 'fixture',
  issuer: 'fixture',
  audience: 'fixture',
  clientId: 'fixture',
  environment: 'test',
  tenantId: 'fixture',
  ownerNamespace: caller.ownerNamespace,
  scope: 'platform.probe',
  ttlSeconds: 30,
}
const model = new ModelGatewayClient(platform, identity)
const speech = new SpeechGatewayClient(platform, identity)

afterEach(() => {
  vi.unstubAllGlobals()
})

function rejectWith(status: number, code: string) {
  vi.stubGlobal('fetch', async () => Response.json({ code, retryable: false }, { status }))
}

it.each([
  [404, 'NOT_FOUND', 404, 'USAGE_NOT_FOUND'],
  [404, 'USAGE_NOT_FOUND', 404, 'USAGE_NOT_FOUND'],
  [403, 'USAGE_ACCESS_DENIED', 403, 'USAGE_ACCESS_DENIED'],
  [404, 'UNEXPECTED', 502, 'PLATFORM_REQUEST_FAILED'],
] as const)('模型与语音查询用量时统一处理 %i %s', async (http, problem, status, code) => {
  rejectWith(http, problem)
  for (const client of [model, speech]) {
    for (const read of ['getUsage', 'getUsageDetail'] as const) {
      await expect(client[read](caller, 'usage-1', randomUUID())).rejects.toMatchObject({ status, code })
    }
  }
})

it('普通 404 不能证明模型或语音原单不存在', async () => {
  rejectWith(404, 'NOT_FOUND')
  const unknown = { status: 502, code: 'PLATFORM_REQUEST_FAILED' }
  await expect(model.lookupInvocation(caller, 'original-key', randomUUID())).rejects.toMatchObject(unknown)
  await expect(speech.getTranscription(caller, 'original-id', randomUUID())).rejects.toMatchObject(unknown)
})
