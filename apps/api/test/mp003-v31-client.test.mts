import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { PlatformMediaClient, type MediaCaller } from '../src/mp-003-client.ts'
import type {
  FrameBundleMediaOutputV31,
  FrameSampleJobRequestV31,
  ProbeRequestV31,
} from '../src/mp-003-contract.ts'

const root = fileURLToPath(new URL('../../..', import.meta.url))

type V31Doc = {
  paths: Record<
    string,
    {
      post?: {
        requestBody?: {
          content: Record<string, { examples: Record<string, { value: unknown }> }>
        }
      }
    }
  >
}

const doc = JSON.parse(readFileSync(resolve(root, 'contracts/mp-003-v3.1/openapi.json'), 'utf8')) as V31Doc
const frameSample = doc.paths['/v3/media/jobs']!.post!.requestBody!.content['application/json']!.examples
  .frameSample!.value as FrameSampleJobRequestV31
const probeRequest = doc.paths['/v3/media/probe']!.post!.requestBody!.content['application/json']!.examples
  .probe!.value as ProbeRequestV31

const caller: MediaCaller = {
  ownerNamespace: 'wb:ic',
  actorId: 'user-1',
  traceId: 'trace-v31-client',
}

type Captured = {
  url: string
  method: string
  headers: Record<string, string>
  body: unknown
}

function clientWithResponses(responses: readonly Response[]): {
  client: PlatformMediaClient
  calls: Captured[]
} {
  const calls: Captured[] = []
  const queue = [...responses]
  const fetchStub = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined
    calls.push({
      url,
      method: init?.method ?? 'GET',
      headers: Object.fromEntries(
        Object.entries((init?.headers ?? {}) as Record<string, string>).map(([key, value]) => [
          key.toLowerCase(),
          value,
        ]),
      ),
      body,
    })
    const response = queue.shift()
    if (response === undefined) throw new Error('测试响应队列耗尽')
    return response
  }) as typeof fetch
  return {
    client: new PlatformMediaClient({
      baseUrl: 'https://platform.test',
      timeoutMs: 1000,
      authorization: () => 'service-token',
      fetch: fetchStub,
    }),
    calls,
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

const output: FrameBundleMediaOutputV31 = {
  byteSize: 1024,
  sha256: 'a'.repeat(64),
  contentType: 'application/octet-stream',
  objectVersion: 'output-v1',
  sourceObjectVersions: ['input-v1'],
  format: 'frame-bundle',
  durationPts: 90_000,
  timeBaseNumerator: 1,
  timeBaseDenominator: 90_000,
}

const probeResult = {
  assetVersionId: 'demo-001',
  sourceObjectVersion: 'input-v1',
  width: 1920,
  height: 1080,
  codedWidth: 1920,
  codedHeight: 1080,
  rotation: 0,
  firstPts: 0,
  durationPts: 90_000,
  timeBaseNumerator: 1,
  timeBaseDenominator: 90_000,
  frameRateNumerator: 30,
  frameRateDenominator: 1,
  endConfirmed: true,
  hasAudio: true,
  videoCodec: 'h264',
  formatName: 'mov,mp4,m4a,3gp,3g2,mj2',
}

test('0.3.1 客户端提交帧包任务并按原单查回执行', async () => {
  const { client, calls } = clientWithResponses([
    jsonResponse({ executionId: 'execution-1' }, 202),
    jsonResponse({
      executionId: 'execution-1',
      status: 'succeeded',
      progress: 100,
      usageId: 'usage-1',
      assetVersionId: 'demo-001',
      output,
    }),
  ])
  assert.deepEqual(await client.submitJobFrameSample(frameSample), {
    kind: 'accepted',
    executionId: 'execution-1',
  })
  const lookup = await client.lookupJobFrameSample({
    contractVersion: '0.3.1',
    context: frameSample.context,
    idempotencyKey: frameSample.idempotencyKey,
    operation: 'media.frame-sample',
  })
  assert.equal(lookup.kind, 'found')
  if (lookup.kind === 'found') assert.deepEqual(lookup.execution.output, output)
  assert.deepEqual(
    calls.map((call) => [call.method, call.url]),
    [
      ['POST', 'https://platform.test/v3/media/jobs'],
      ['POST', 'https://platform.test/v3/executions/lookup'],
    ],
  )
  assert.deepEqual(calls[0]!.body, frameSample)
  assert.equal(calls[0]!.headers.authorization, 'Bearer service-token')
  assert.equal(calls[0]!.headers['x-trace-id'], frameSample.context.traceId)
})

test('0.3.1 客户端独立取消、续签、查询执行与探测', async () => {
  const { client, calls } = clientWithResponses([
    jsonResponse({ executionId: 'execution-1' }, 202),
    jsonResponse({ executionId: 'execution-1', authorizationExpiresAt: '2030-01-01T00:05:00Z' }),
    jsonResponse({
      executionId: 'execution-1',
      status: 'running',
      progress: 25,
      usageId: 'usage-1',
      assetVersionId: 'demo-001',
    }),
    jsonResponse(probeResult),
  ])
  assert.deepEqual(await client.cancelExecutionV31('execution-1', caller, 'tenant-1'), {
    kind: 'accepted',
  })
  assert.deepEqual(
    await client.renewExecutionV31(
      'execution-1',
      { context: frameSample.context, transfer: frameSample.transfer },
      caller,
      'tenant-1',
    ),
    { kind: 'renewed', authorizationExpiresAt: '2030-01-01T00:05:00Z' },
  )

  const running = await client.getExecutionV31('execution-1', caller, 'tenant-1')
  assert.equal(running.kind, 'found')
  if (running.kind === 'found') assert.equal(running.execution.status, 'running')
  await client.probeMediaV31(probeRequest)
  assert.deepEqual(
    calls.map((call) => [call.method, call.url]),
    [
      ['POST', 'https://platform.test/v3/executions/execution-1/cancel'],
      ['POST', 'https://platform.test/v3/executions/execution-1/renew'],
      ['GET', 'https://platform.test/v3/executions/execution-1'],
      ['POST', 'https://platform.test/v3/media/probe'],
    ],
  )
  assert.equal((calls[1]!.body as { contractVersion: string }).contractVersion, '0.3.1')
  assert.deepEqual((calls[1]!.body as { transfer: unknown }).transfer, frameSample.transfer)
  assert.equal(calls[2]!.headers['x-tenant-id'], 'tenant-1')
  assert.equal(calls[2]!.headers['x-namespace'], 'wb:ic')
  assert.equal(calls[2]!.headers['x-actor-id'], 'user-1')
  assert.equal(calls[3]!.headers['x-trace-id'], probeRequest.context.traceId)
})

test('0.3.1 查单区分权威未受理与故障，坏执行响应不冒充完成', async () => {
  const { client } = clientWithResponses([
    new Response(null, { status: 204 }),
    new Response('unavailable', { status: 503, headers: { 'content-type': 'text/plain' } }),
    jsonResponse({
      executionId: 'execution-2',
      status: 'succeeded',
      progress: 100,
      usageId: 'usage-2',
      assetVersionId: 'demo-001',
      output: { ...output, byteSize: 0 },
    }),
  ])
  assert.deepEqual(
    await client.lookupJobFrameSample({
      contractVersion: '0.3.1',
      context: frameSample.context,
      idempotencyKey: frameSample.idempotencyKey,
      operation: 'media.frame-sample',
    }),
    { kind: 'authoritative-not-accepted', status: 204, mayAutoResubmit: true },
  )
  assert.deepEqual(
    await client.lookupJobFrameSample({
      contractVersion: '0.3.1',
      context: frameSample.context,
      idempotencyKey: 'sample-missing',
      operation: 'media.frame-sample',
    }),
    { kind: 'unknown', mayAutoResubmit: false },
  )
  const invalid = await client.getExecutionV31('execution-2', caller, 'tenant-1')
  assert.deepEqual(invalid, {
    kind: 'error',
    status: 502,
    code: 'PLATFORM_RESPONSE_INVALID',
    retryable: false,
  })
})
