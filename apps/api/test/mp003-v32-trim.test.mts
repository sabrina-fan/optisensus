import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as media from '../src/mp-003-contract.ts'
import { PlatformMediaClient } from '../src/mp-003-client.ts'
import { readJson, sha256 } from './support/mp003-v3-fixtures.mts'

const directory = 'contracts/mp-003-v3.2'
type Examples = Record<string, { value: unknown }> &
  Record<'trimMp4' | 'trimWav', { value: media.TrimJobRequestV32 }>
const doc = readJson(directory + '/openapi.json') as {
  paths: Record<
    string,
    { post: { requestBody: { content: { 'application/json': { examples: Examples } } } } }
  >
}
const jobs = doc.paths['/v3/media/jobs']!.post.requestBody.content['application/json'].examples
const mp4 = jobs.trimMp4!.value
const wav = jobs.trimWav!.value
const caller = {
  ownerNamespace: mp4.context.namespace,
  actorId: mp4.context.actorId,
  traceId: mp4.context.traceId,
}
const tenant = mp4.context.tenantId

test('MP-003 0.3.2 的全部示例可校验，时间裁剪仅接受 0.3.2、单源和匹配的输出授权', () => {
  for (const { value } of Object.values(jobs)) assert.deepEqual(media.validateJobRequestV3(value), [])
  for (const job of [mp4, wav]) {
    const { transfer, output } = job
    const read = transfer.readGrants[0]!
    const bad = [
      ...['0.3.0', '0.3.1', '0.3.3'].map((contractVersion) => ({ ...job, contractVersion })),
      { ...job, transfer: { ...transfer, readGrants: [] } },
      { ...job, transfer: { ...transfer, readGrants: [read, read] } },
      { ...job, transfer: { ...transfer, readGrants: [{ ...read, sha256: 'bad' }] } },
      {
        ...job,
        transfer: {
          ...transfer,
          writeGrant: {
            ...transfer.writeGrant,
            contentType: output.format === 'mp4' ? 'audio/wav' : 'video/mp4',
          },
        },
      },
      { ...job, output: { ...output, format: 'm4a' } },
      { ...job, output: { ...output, channels: 1 } },
      { ...job, context: { ...job.context, actorId: '' } },
      { ...job, idempotencyKey: '' },
      ...[
        [-1, 500],
        [1, 500],
        [500, 500],
        [1000, 500],
        [0.5, 600],
        [0, 500.1],
        [0, Number.MAX_SAFE_INTEGER + 1],
        [0, Infinity],
        [NaN, 600],
        ['0', 500],
        [null, 500],
        [0, undefined],
      ].map(([startMs, endMs]) => ({ ...job, output: { ...output, startMs, endMs } })),
    ]
    for (const input of bad) assert.ok(media.validateJobRequestV3(input).length)
    for (const startMs of [0, Number.MAX_SAFE_INTEGER - 500])
      assert.deepEqual(
        media.validateJobRequestV3({ ...job, output: { ...output, startMs, endMs: startMs + 500 } }),
        [],
      )
  }
})

test('裁剪摘要包括起止和格式，授权续期、跟踪 ID 与幂等键不改变语义', () => {
  for (const job of [mp4, wav]) {
    const digest = media.requestSemanticDigest(job)
    assert.equal(digest, media.requestSemanticDigestV3(job))
    for (const patch of [
      { startMs: 499 },
      { endMs: 1501 },
      { format: job.output.format === 'wav' ? ('mp4' as const) : ('wav' as const) },
    ]) {
      assert.notEqual(media.requestSemanticDigest({ ...job, output: { ...job.output, ...patch } }), digest)
    }
    assert.equal(
      media.requestSemanticDigest({
        ...job,
        context: { ...job.context, traceId: 'next' },
        idempotencyKey: 'next',
        transfer: {
          readGrants: [
            {
              ...job.transfer.readGrants[0]!,
              url: 'https://example.invalid/new',
              expiresAt: '2030-01-01T00:00:00Z',
            },
          ],
          writeGrant: { ...job.transfer.writeGrant, url: 'https://example.invalid/destination' },
        },
      }),
      digest,
    )
  }
})

function responseClient(...responses: (Response | Error)[]) {
  const calls: { path: string; body: unknown }[] = []
  const client = new PlatformMediaClient({
    baseUrl: 'https://example.invalid',
    authorization: () => 'synthetic',
    timeoutMs: 1000,
    fetch: async (url, options) => {
      calls.push({
        path: new URL(url instanceof Request ? url.url : url).pathname,
        body: typeof options?.body === 'string' ? JSON.parse(options.body) : undefined,
      })
      const response = responses.shift()
      if (!response || response instanceof Error) throw response
      return response
    },
  })
  return { calls, client }
}

test('裁剪续签沿用 0.3.2，旧调用继续使用 0.3.0', async () => {
  const { client, calls } = responseClient(
    Response.json({ authorizationExpiresAt: '2030-01-01T00:00:00Z' }),
    Response.json({ authorizationExpiresAt: '2030-01-01T00:00:00Z' }),
  )
  const input = { context: mp4.context, transfer: mp4.transfer }
  for (const [i, version] of (['0.3.2', '0.3.0'] as const).entries()) {
    const result = await client.renewExecutionV3(
      'e',
      i === 0 ? { ...input, contractVersion: '0.3.2' } : input,
      caller,
      tenant,
    )
    assert.equal(result.kind, 'renewed')
    const body = calls[i]?.body as media.RenewRequestV3
    assert.equal(body.contractVersion, version)
    assert.deepEqual(media.validateRenewRequestV3(body), [])
  }
})

test('锁定 0.3.2 契约、SDK 以及全部兼容版本', () => {
  const lock = media.MP003_V3_2_CONTRACT
  assert.equal(lock.version, '0.3.2')
  assert.equal(sha256(directory + '/openapi.json'), lock.sha256)
  assert.deepEqual(readJson(directory + '/pin.json'), lock)
  assert.deepEqual(readJson(directory + '/sdk-lock.json'), {
    ...media.MP003_V3_2_SDK_LOCK,
    contract: lock,
    compatibleContracts: [
      media.MP003_V3_1_CONTRACT,
      media.MP003_V3_CONTRACT,
      media.MP003_CONTRACT,
      media.MP003_V1_CONTRACT,
    ],
  })
})

function lookup(job: media.TrimJobRequestV32): media.LookupRequestV3 {
  const { contractVersion, operation, context, idempotencyKey } = job
  return { contractVersion, operation, context, idempotencyKey }
}

function success(job: media.TrimJobRequestV32) {
  return {
    executionId: 'e',
    usageId: 'u',
    assetVersionId: job.assetVersionId,
    status: 'succeeded',
    progress: 100,
    output: {
      byteSize: 128,
      sha256: 'a'.repeat(64),
      contentType: job.transfer.writeGrant.contentType,
      objectVersion: 'result',
      sourceObjectVersions: [job.transfer.readGrants[0]!.objectVersion],
      format: job.output.format,
      durationPts: 1000,
      timeBaseNumerator: 1,
      timeBaseDenominator: 1000,
      ...(job.output.format === 'mp4' ? { width: 640, height: 360 } : {}),
    },
  }
}
test('单源 MP4 与 WAV 复用 v3 受理、查单、执行、取消与用量，核对回执格式和来源', async () => {
  for (const job of [mp4, wav]) {
    const receipt = success(job)
    const usage = {
      usageId: 'u',
      executionId: 'e',
      assetVersionId: job.assetVersionId,
      state: 'settled',
      quantity: 1,
    }
    const { calls, client } = responseClient(
      Response.json({ executionId: 'e' }, { status: 202 }),
      Response.json(receipt),
      Response.json(receipt),
      Response.json(usage),
      new Response(null, { status: 202 }),
    )
    assert.deepEqual(await client.submitJob(job), { kind: 'accepted', executionId: 'e' })
    assert.deepEqual(await client.lookupJob(lookup(job)), { kind: 'found', execution: receipt })
    assert.deepEqual(await client.getExecutionV3('e', caller, tenant), { kind: 'found', execution: receipt })
    assert.deepEqual(await client.getUsageV3('u', caller, tenant), { kind: 'found', usage })
    assert.equal((await client.cancelExecutionV3('e', caller, tenant)).kind, 'accepted')
    assert.deepEqual(
      calls.map((c) => c.path),
      [
        '/v3/media/jobs',
        '/v3/executions/lookup',
        '/v3/executions/e',
        '/v3/usage/u',
        '/v3/executions/e/cancel',
      ],
    )
    assert.deepEqual(calls[0]?.body, job)
    assert.deepEqual(calls[1]?.body, lookup(job))
    assert.deepEqual(media.validateMediaOutputForRequest(receipt.output, job), [])
    for (const patch of [
      { sourceObjectVersions: ['other'] },
      { sha256: 'bad' },
      { format: 'm4a' },
      { contentType: 'audio/mp4' },
      { durationPts: 0 },
      { byteSize: job.transfer.writeGrant.maxBytes + 1 },
      { unknown: true },
    ]) {
      assert.ok(media.validateMediaOutputForRequest({ ...receipt.output, ...patch }, job).length)
    }
  }
})

test('提交超时只查单，只有权威 204 允许重投，越界拒绝不重试', async () => {
  const timeout = new DOMException('timeout', 'TimeoutError')
  const { client, calls } = responseClient(
    timeout,
    timeout,
    new Response(null, { status: 404 }),
    new Response(null, { status: 503 }),
    new Response(null, { status: 204 }),
    Response.json({ code: 'POINT_OUT_OF_RANGE', traceId: 't', retryable: false }, { status: 422 }),
    Response.json({ code: 'IDEMPOTENCY_CONFLICT', traceId: 't', retryable: false }, { status: 409 }),
  )
  assert.deepEqual(await client.submitJob(wav), { kind: 'ambiguous', reason: 'timeout' })
  for (const expected of ['unknown', 'not-found', 'unknown', 'authoritative-not-accepted']) {
    const result = await client.lookupJob(lookup(wav))
    assert.equal(result.kind, expected)
    assert.ok(result.kind !== 'found')
    assert.equal(result.mayAutoResubmit, expected === 'authoritative-not-accepted')
  }
  assert.equal(calls.filter((c) => c.path === '/v3/media/jobs').length, 1)
  assert.deepEqual(await client.submitJob(wav), {
    kind: 'rejected',
    status: 422,
    code: 'POINT_OUT_OF_RANGE',
    retryable: false,
  })
  assert.deepEqual(await client.submitJob(mp4), { kind: 'conflict', code: 'IDEMPOTENCY_CONFLICT' })
})

test('无效裁剪不发请求，异常查单不得触发重投或冒充成功', async () => {
  const malformed = { ...success(mp4), output: null }
  const { client, calls } = responseClient(Response.json(malformed), Response.json(malformed))
  const rejected = await client.submitJob({ ...mp4, output: { ...mp4.output, startMs: 1001 } })
  assert.equal(calls.length, 0)
  assert.deepEqual(rejected, { kind: 'rejected', status: 400, code: 'INVALID_REQUEST', retryable: false })
  assert.deepEqual(await client.lookupJob(lookup(mp4)), { kind: 'invalid', mayAutoResubmit: false })
  assert.equal((await client.getExecutionV3('e', caller, tenant)).kind, 'error')
})

test('无效裁剪查单无法取得重投许可，有效失败回执保留错误和用量关联', async () => {
  const denied = responseClient(new Response(null, { status: 204 }))
  const invalid = { ...lookup(wav), idempotencyKey: '' }
  assert.deepEqual(await denied.client.lookupJob(invalid), { kind: 'invalid', mayAutoResubmit: false })
  assert.equal(denied.calls.length, 0)
  const failed = {
    executionId: 'e',
    usageId: 'u',
    assetVersionId: wav.assetVersionId,
    status: 'failed',
    progress: 0,
    error: { code: 'POINT_OUT_OF_RANGE', traceId: 't', retryable: false },
  }
  const { client } = responseClient(Response.json(failed), Response.json({ ...failed, error: null }))
  assert.deepEqual(await client.lookupJob(lookup(wav)), { kind: 'found', execution: failed })
  assert.deepEqual(await client.lookupJob(lookup(wav)), { kind: 'invalid', mayAutoResubmit: false })
})
