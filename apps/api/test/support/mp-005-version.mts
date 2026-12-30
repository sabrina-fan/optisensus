import { createHash, generateKeyPairSync, verify } from 'node:crypto'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { resolveApiConfig } from '../../src/platform-readiness.ts'
import { MP005_CONTRACT } from '../../src/mp-005-contract.ts'
import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
test('MP-005 未选版沿用旧版，非法配置阻止启动', () => {
  assert.equal(resolveApiConfig({}).platform.mp005Version, undefined)
  assert.equal(resolveApiConfig({ TC_PLATFORM_MP005_VERSION: '0.8.0' }).platform.mp005Version, undefined)
  assert.equal(resolveApiConfig({ TC_PLATFORM_MP005_VERSION: '0.9.0' }).platform.mp005Version, '0.9.0')
  for (const version of ['', 'latest', '0.9', '1.0.0'])
    assert.throws(
      () => resolveApiConfig({ TC_PLATFORM_MP005_VERSION: version }),
      /TC_PLATFORM_MP005_VERSION/u,
    )
})

function sampleInvocation() {
  const now = new Date().toISOString()
  return {
    invocationId: 'inv',
    profileKey: 'p',
    purpose: 'video.generate',
    modelId: 'm',
    provider: 'video-test',
    configVersion: 1,
    credentialAlias: 'alias',
    status: 'succeeded',
    usageId: null,
    parameters: {},
    inputDigest: '1'.repeat(64),
    providerRequestId: null,
    cancelRequested: false,
    output: null,
    error: null,
    usage: null,
    stream: null,
    createdAt: now,
    updatedAt: now,
    completedAt: now,
  }
}
async function fixture(t: TestContext, version: string) {
  const { ModelGatewayClient } = (await import(
    new URL('../../dist/model-gateway.client.js', import.meta.url).href
  )) as typeof import('../../src/model-gateway.client.ts')
  const { ModelConfigClient } = (await import(
    new URL('../../dist/model-config.client.js', import.meta.url).href
  )) as typeof import('../../src/model-config.client.ts')
  const current = version === '0.9.0'
  const { platform } = resolveApiConfig(current ? { TC_PLATFORM_MP005_VERSION: version } : {})
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const caller = { ownerNamespace: 'test', actorId: 'actor' }
  const identity = {
    privateKey,
    keyId: 'test',
    issuer: 'local',
    audience: 'test',
    clientId: 'test',
    environment: 'test',
    tenantId: 'test',
    ownerNamespace: 'test',
    scope: '',
    ttlSeconds: 30,
  }
  const client = new ModelGatewayClient(platform, identity)
  const admin = new ModelConfigClient(platform, {
    ...identity,
    catalogClientId: 'test',
    scope: 'model.admin',
  })
  const seen: string[] = []
  let contractVersion: string = version
  const invocation = sampleInvocation()
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname
    const jwt = new Headers(init.headers).get('authorization')?.slice(7).split('.')
    assert.ok(jwt?.[0] && jwt[1] && jwt[2])
    assert.ok(verify(null, Buffer.from(jwt[0] + '.' + jwt[1]), publicKey, Buffer.from(jwt[2], 'base64url')))
    const claims = JSON.parse(Buffer.from(jwt[1], 'base64url').toString()) as { mp005Version?: string }
    assert.equal(claims.mp005Version, current && path.startsWith('/v1/models/') ? version : undefined)
    seen.push(path)
    if (path.endsWith('/stream')) {
      const event = { contractVersion, traceId: 'trace', delta: 'ok', index: 0, invocationId: 'inv' }
      return new Response('event: chunk\ndata: ' + JSON.stringify(event) + '\n\n', {
        headers: { 'content-type': 'text/event-stream' },
      })
    }
    return Response.json({ contractVersion, traceId: 'trace', profiles: [], credentials: [], invocation })
  })
  return {
    client,
    admin,
    seen,
    caller,
    current,
    mismatch: () => {
      contractVersion = current ? '0.8.0' : '0.9.0'
    },
  }
}
for (const version of ['0.8.0', '0.9.0'] as const) {
  test('MP-005 ' + version + ' 目录、管理、回查和流首帧锁定路径、签名和响应，usage 独立', async (t) => {
    const { client, admin, seen, caller, current, mismatch } = await fixture(t, version)
    const catalog = () => client.listCapabilities(caller, {}, 'trace')
    const credentials = () => admin.listCredentials(caller, 'trace')
    const lookup = () => client.lookupInvocation(caller, 'key', 'trace')
    const stream = async () => {
      const result = await client.openStream(
        caller,
        { purpose: 'test', profileKey: 'test', idempotencyKey: 'key', parameters: {}, input: {} },
        'trace',
      )
      try {
        return await result.events.next()
      } finally {
        result.abort()
      }
    }
    assert.deepEqual(await catalog(), [])
    assert.deepEqual(await credentials(), [])
    assert.equal((await lookup()).invocationId, 'inv')
    const first = await stream()
    assert.equal(first.done, false)
    assert.equal(first.value.type, 'chunk')
    mismatch()
    for (const fn of [catalog, credentials, lookup, stream])
      await assert.rejects(fn(), { code: 'PLATFORM_RESPONSE_INVALID' })
    await assert.rejects(client.getUsage(caller, 'usage', 'trace'), { code: 'PLATFORM_RESPONSE_INVALID' })
    const prefix = current ? '/v1/models/v0.9/' : '/v1/models/'
    const paths = ['capabilities', 'credentials', 'invocations/lookup', 'invocations/stream'].map(
      (x) => prefix + x,
    )
    assert.deepEqual(seen, [...paths, ...paths, '/v1/usage/usage'])
  })
}

export function assertCurrentRoutes(root: string, legacyPaths: Record<string, unknown>) {
  const folder = join(root, 'contracts/mp-005-v0.9')
  const current = readFileSync(join(folder, 'openapi.json'))
  assert.deepEqual(JSON.parse(readFileSync(join(folder, 'pin.json'), 'utf8')), MP005_CONTRACT)
  assert.equal(createHash('sha256').update(current).digest('hex'), MP005_CONTRACT.sha256)
  const newer = JSON.parse(current.toString('utf8')) as {
    info: { version: string }
    paths: Record<string, unknown>
  }
  assert.equal(newer.info.version, MP005_CONTRACT.version)
  const paths = [
    ...Object.keys(legacyPaths),
    '/v1/models/cost/prices',
    '/v1/models/cost/bills',
    '/v1/models/cost/quote',
  ]
  assert.deepEqual(
    Object.keys(newer.paths).sort(),
    paths.map((path) => path.replace('/v1/models/', '/v1/models/v0.9/')).sort(),
  )
}

test('旧版三项控制均在报价与发单前拒绝，启用新版后服务不认识路径也不回退', async (t) => {
  const { client, caller, seen } = await fixture(t, '0.8.0')
  const error = { code: 'MODEL_GENERATION_COMBINATION_UNSUPPORTED' }
  for (const control of [
    { shots: [{ prompt: 'x', durationSec: 5 }] },
    { elements: [{ role: 'product' }] },
    { sourceDraft: { invocationId: 'i', platformVersionId: 'v' } },
  ]) {
    const request = {
      idempotencyKey: 'key',
      profileKey: 'p',
      purpose: 'media.generate',
      parameters: {},
      expectedModel: { modelId: 'm', configVersion: 1 },
      input: { generation: { kind: 'video', ...control } },
    }
    await assert.rejects(client.quoteCost(caller, request, 'trace'), error)
    await assert.rejects(client.submitInvocation(caller, request, 'trace'), error)
  }
  assert.deepEqual(seen, [])
  t.mock.restoreAll()
  const current = await fixture(t, '0.9.0')
  const paths: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    paths.push(new URL(url).pathname)
    return Response.json({ code: 'NOT_FOUND' }, { status: 404 })
  })
  await assert.rejects(current.client.listCapabilities(caller, {}, 'trace'))
  assert.deepEqual(paths, ['/v1/models/v0.9/capabilities'])
})

test('MP-005 同一 SSE 只接受一个已知版本，目录与原键按实际响应版读取', async () => {
  const { readPlatformModelStream } = (await import(
    new URL('../../dist/mp-005-stream.js', import.meta.url).href
  )) as typeof import('../../src/mp-005-stream.ts')
  const { parseCapabilitiesResponse, parseInvocationResponse } = (await import(
    new URL('../../dist/mp-005-views.js', import.meta.url).href
  )) as typeof import('../../src/mp-005-views.ts')
  async function chunks(...versions: string[]) {
    const frames = versions.map(
      (contractVersion, index) =>
        'event: chunk\ndata: ' +
        JSON.stringify({ contractVersion, index, traceId: 'test', delta: 'ok', invocationId: 'inv' }) +
        '\n\n',
    )
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode(frames.join('')))
        c.close()
      },
    })
    const items = []
    for await (const item of readPlatformModelStream(stream)) items.push(item)
    return items
  }
  const invocation = sampleInvocation()
  for (const contractVersion of ['0.8.0', '0.9.0']) {
    const envelope = { contractVersion, traceId: 'test', profiles: [], invocation }
    assert.deepEqual(parseCapabilitiesResponse(envelope), [])
    assert.equal(parseInvocationResponse(envelope)?.invocationId, 'inv')
    assert.equal((await chunks(contractVersion)).length, 1)
  }
  await assert.rejects(chunks('0.8.0', '0.9.0'))
  await assert.rejects(chunks('0.10.0'))
})
