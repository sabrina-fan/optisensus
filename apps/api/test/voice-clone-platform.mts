import { connectGeneratedClient } from '@optisensus/database'
import { seedLAsset, updateLAssetMetadata } from '../../../infrastructure/database/support/mp-005-assets.mts'
import { generateKeyPairSync } from 'node:crypto'
import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { ModelHarness } from './support/mp-005-harness.mts'
function forwardHeaders(req: IncomingMessage) {
  const headers = new Headers()
  for (const [k, v] of Object.entries(req.headers))
    if (typeof v === 'string' && !['connection', 'host', 'content-length'].includes(k)) headers.set(k, v)
  return headers
}
// 复用签名、授权、幂等、用量模拟器，仅替换合成供应商的任务输出。
export function voiceSimulator(harness: () => ModelHarness, modelId: string) {
  const fault = { lose: false, corrupt: false, loseSynthesis: false, deployment: 'DEPLOYING' }
  const outputs = new Map<string, unknown>()
  async function forward(req: IncomingMessage, res: ServerResponse) {
    const h = harness()
    const path = req.url!
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    const headers = forwardHeaders(req)
    const target = path.startsWith('/v1/storage/') ? h.platform!.url : h.simulator.url
    const response = await fetch(target + path, {
      method: req.method!,
      headers,
      ...(body.length && { body: new Uint8Array(body) }),
      redirect: 'manual',
    })
    const payload = await response.text()
    if (fault.loseSynthesis && path === '/v1/speech/syntheses') {
      fault.loseSynthesis = false
      res.destroy()
      return
    }
    if (!path.startsWith('/v1/models/invocations') || !response.ok) {
      res.writeHead(response.status, { 'content-type': 'application/json' }).end(payload)
      return
    }
    respond(req, res, payload, body, response.status)
  }
  function respond(req: IncomingMessage, res: ServerResponse, payload: string, body: Buffer, status: number) {
    const data = JSON.parse(payload) as {
      invocation: { invocationId: string; inputDigest: string; output: unknown }
    }
    const view = data.invocation
    if (req.method === 'POST') {
      const { action } = (JSON.parse(body.toString()) as { input: { action: string } }).input
      outputs.set(view.invocationId, {
        action,
        targetModel: modelId,
        ...(action === 'query' && { status: fault.deployment }),
      })
      if (fault.lose) {
        fault.lose = false
        res.destroy()
        return
      }
    }
    view.output = outputs.get(view.invocationId)
    if (fault.corrupt) view.inputDigest = '0'.repeat(64)
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data))
  }
  const proxy = createServer((req, res) => void forward(req, res).catch(() => res.destroy()))
  return { proxy, outputs, fault }
}

export async function seedVoiceFile(
  h: ModelHarness,
  source: {
    assetId: string
    versionId: string
    namespace: string
    workspaceId: string
    projectId: string
    retentionClass: 'original' | 'result'
    bytes: Buffer
    digest: string
  },
) {
  const { assetId, versionId, namespace, workspaceId, projectId, retentionClass, bytes, digest } = source
  const file = { fileName: 'synthetic.wav', contentType: 'audio/wav' }
  h.platform!.seedUnregisteredVersion({
    ownerNamespace: namespace,
    versionId,
    retentionClass,
    bytes,
    ...file,
  })
  const db = await connectGeneratedClient('business', h.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
  try {
    await seedLAsset(db, {
      assetId,
      versionId,
      workspaceId,
      ownerNamespace: namespace,
      projectId,
      digest,
      ...file,
    })
    await updateLAssetMetadata(db, { assetId, name: '合成声音', category: 'audio', ...file })
  } finally {
    await db.$disconnect()
  }
}
export async function verifyOrdinaryClients(baseUrl: string) {
  const { ModelGatewayClient } = (await import(
    new URL('../dist/model-gateway.client.js', import.meta.url).href
  )) as typeof import('../src/model-gateway.client.ts')
  const { SpeechGatewayClient } = (await import(
    new URL('../dist/speech-gateway.client.js', import.meta.url).href
  )) as typeof import('../src/speech-gateway.client.ts')
  const caller = { ownerNamespace: 'ns_voice', actorId: 'member' }
  const platform = { baseUrl, timeoutMs: 1000 }
  const identity = {
    ownerNamespace: caller.ownerNamespace,
    privateKey: generateKeyPairSync('ed25519').privateKey,
    keyId: 'fixture',
    issuer: 'fixture',
    audience: 'fixture',
    clientId: 'fixture',
    environment: 'test',
    tenantId: 'fixture',
    scope: 'platform.probe',
    ttlSeconds: 30,
  }
  const models = new ModelGatewayClient(platform, identity)
  const speech = new SpeechGatewayClient(platform, identity)
  const model = { purpose: 'speech.synthesize', profileKey: 'clone-a', parameters: {} }
  const synthesis = { text: '样例', voice: 'clone:unauthorized', rate: 1 }
  const idempotencyKey = 'ordinary'
  const denied = { code: 'INVALID_INPUT', reason: 'voice_project_required' }
  const request = { model, synthesis, idempotencyKey }
  await assert.rejects(speech.submitSynthesis(caller, request, 'test'), denied)
  await assert.rejects(speech.lookupSynthesis(caller, request, 'test'), denied)
  await assert.rejects(
    models.submitInvocation(caller, { ...model, idempotencyKey, input: { synthesis } }, 'test'),
    denied,
  )
  await assert.rejects(
    models.submitInvocation(
      caller,
      { ...model, idempotencyKey, purpose: 'speech.enroll', input: { action: 'query' } },
      'test',
    ),
    denied,
  )
}
