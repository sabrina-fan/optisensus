import type { PlatformWriteGrant as WriteGrant } from '../src/asset-preview-write-platform.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isRecord } from './support/mp-003-simulator-shared.mts'
import { PlatformMediaClient } from '../src/mp-003-client.ts'
import { audioM4a, clientFor, callerOf } from './support/mp003-v3-fixtures.mts'
import { validateMediaOutputForRequest } from '../src/mp-003-contract.ts'
import {
  context,
  caller,
  source,
  wav,
  digest,
  probe,
  setup,
  video,
  trimSetup,
} from './support/mp-003-simulator-derive-fixtures.mts'
test('IC-003 整轨 0.3.0 WAV 经 MP-002 真实回环写入、完成并读回预制产物', async (t) => {
  const { client, sim, assetVersionId, grants, verify } = await setup(t)
  const { transfer, writeId } = await grants('audio/wav')
  const job = { ...audioM4a, assetVersionId, transfer, output: { format: 'wav' as const } }
  sim.setDeriveFixture(assetVersionId, { output: job.output, bytes: wav })
  const accepted = await client.submitJob(job)
  assert.equal(accepted.kind, 'accepted')
  const result = await client.getExecutionV3(accepted.executionId, caller, context.tenantId)
  assert.equal(result.kind, 'found')
  assert.equal(result.execution.status, 'succeeded')
  const { output } = result.execution
  assert.ok(output)
  assert.equal(output.objectVersion, writeId)
  assert.equal(output.sha256, digest(wav))
  assert.equal((output.durationPts * output.timeBaseNumerator) / output.timeBaseDenominator, 2)
  assert.deepEqual(validateMediaOutputForRequest(output, job), [])
  await verify(writeId, wav)
})

for (const format of ['mp4', 'wav'] as const) {
  test('IC-003 0.3.2 以首点为零，恰至源尾 500ms，回执丢失后查原单 ' + format, async (t) => {
    const { sim, client, job, verify, writeId, bytes } = await trimSetup(t, format)
    sim.dropNextReceiptAfterPersist()
    const result = await client.submitJob(job)
    assert.equal(result.kind, 'ambiguous')
    const { idempotencyKey, operation, contractVersion } = job
    const found = await client.lookupJob({ contractVersion, operation, context, idempotencyKey })
    assert.equal(found.kind, 'found')
    const { execution } = found
    assert.equal(execution.status, 'succeeded')
    assert.ok(execution.output)
    assert.deepEqual(validateMediaOutputForRequest(execution.output, job), [])
    assert.equal(execution.output.durationPts, 500)
    assert.equal(execution.output.timeBaseDenominator, 1000)
    assert.equal(execution.output.objectVersion, writeId)
    assert.equal(execution.output.format, format)
    assert.equal('width' in execution.output, format === 'mp4')
    assert.equal(sim.submissionsFor(idempotencyKey).length, 1)
    await verify(writeId, bytes)
    assert.deepEqual(await client.submitJob(job), { kind: 'accepted', executionId: execution.executionId })
    assert.equal(
      (await client.submitJob({ ...job, output: { ...job.output, startMs: 1400 } })).kind,
      'conflict',
    )
    assert.equal(sim.executions.size, 1)
    const usage = await client.getUsageV3(execution.usageId, caller, context.tenantId)
    assert.equal(usage.kind, 'found')
    assert.equal(usage.usage.quantity, 1)
  })
}

test('IC-003 续签校验版本与来源，丢授权后按原执行写进新目标', async (t) => {
  const { sim, client, job, verify, grants, post, writeId } = await trimSetup(t, 'mp4', true)
  const result = await client.submitJob(job)
  assert.equal(result.kind, 'accepted')
  const id = result.executionId
  sim.loseGrants(id)
  const next = await grants('video/mp4')
  assert.equal(new URL(next.transfer.writeGrant.url).protocol, 'https:')
  const renewal = { contractVersion: job.contractVersion, transfer: next.transfer, context }
  const wrongVersion = await client.renewExecutionV3(
    id,
    { ...renewal, contractVersion: '0.3.0' },
    caller,
    context.tenantId,
  )
  assert.equal(wrongVersion.kind, 'error')
  const bad = structuredClone(renewal)
  bad.transfer.readGrants[0]!.sha256 = 'b'.repeat(64)
  const denied = await client.renewExecutionV3(id, bad, caller, context.tenantId)
  assert.equal(denied.kind, 'error')
  assert.equal(denied.status, 409)
  assert.equal((await sim.completeUploaded(id)).status, 'queued')
  const renewed = await client.renewExecutionV3(id, renewal, caller, context.tenantId)
  assert.equal(renewed.kind, 'renewed')
  assert.equal((await sim.completeUploaded(id)).status, 'succeeded')
  await verify(next.writeId, video)
  assert.equal((await post('write-grants/' + writeId + '/complete', { sha256: digest(video) })).status, 409)
  assert.equal(sim.submissionsFor(job.idempotencyKey).length, 1)
})

test('IC-003 取消后不写，释放用量，迟到完成不发布', async (t) => {
  const { sim, client, job, post, writeId } = await trimSetup(t, 'wav', true)
  const result = await client.submitJob(job)
  assert.equal(result.kind, 'accepted')
  const id = result.executionId
  assert.equal((await client.cancelExecutionV3(id, caller, context.tenantId)).kind, 'accepted')
  const final = await sim.completeUploaded(id)
  assert.equal(final.status, 'cancelled')
  const usage = await client.getUsageV3(String(final.usageId), caller, context.tenantId)
  assert.equal(usage.kind, 'found')
  assert.equal(usage.usage.state, 'released')
  assert.equal(usage.usage.quantity, 0)
  assert.equal((await post('write-grants/' + writeId + '/complete', { sha256: digest(wav) })).status, 409)
})

test('IC-003 过期授权不能写，重复提交不能替代续签', async (t) => {
  const { sim, client, job, post, writeId } = await trimSetup(t, 'mp4', true)
  job.transfer.readGrants[0]!.expiresAt = '2020-01-01T00:00:00Z'
  const result = await client.submitJob(job)
  assert.equal(result.kind, 'accepted')
  const id = result.executionId
  assert.throws(() => sim.complete(id, { sha256: digest(source) }), /completeUploaded/u)
  assert.equal((await sim.completeUploaded(id)).status, 'queued')
  assert.equal((await client.submitJob(job)).kind, 'accepted')
  assert.equal((await sim.completeUploaded(id)).status, 'queued')
  assert.equal((await post('write-grants/' + writeId + '/complete', { sha256: digest(video) })).status, 409)
})

function invalidate(
  scenario: string,
  { job, sim, assetVersionId, bytes }: Awaited<ReturnType<typeof trimSetup>>,
) {
  if (scenario === '超过源尾1ms') job.output.endMs = 2001
  if (scenario === '区间无夹具') job.output.startMs = 1000
  if (scenario === '缺音轨') sim.setProbe(assetVersionId, { ...probe, hasAudio: false })
  if (scenario === '缺视频轨') sim.setProbe(assetVersionId, { ...probe, videoCodec: '' })
  if (scenario === '原件') sim.setDeriveFixture(assetVersionId, { output: job.output, bytes: source })
  if (scenario === '超额') job.transfer.writeGrant.maxBytes = bytes.length - 1
  if (scenario === '无效读签名') job.transfer.readGrants[0]!.url += 'x'
  if (scenario === '无效写签名') job.transfer.writeGrant.url += 'x'
}

for (const [scenario, code] of [
  ['超过源尾1ms', 'SIMULATED_RANGE_EXCEEDED'],
  ['缺音轨', 'SIMULATED_AUDIO_MISSING'],
  ['缺视频轨', 'SIMULATED_VIDEO_MISSING'],
  ['区间无夹具', 'SIMULATED_FIXTURE_MISSING'],
  ['原件', 'SIMULATED_TRANSFER_FAILED'],
  ['超额', 'SIMULATED_TRANSFER_FAILED'],
  ['无效读签名', 'SIMULATED_TRANSFER_FAILED'],
  ['无效写签名', 'SIMULATED_TRANSFER_FAILED'],
] as const) {
  test('IC-003 拒绝' + scenario + '，不发布产物', async (t) => {
    const env = await trimSetup(t, scenario === '缺音轨' ? 'wav' : 'mp4')
    const { client, job, post, writeId, bytes } = env
    invalidate(scenario, env)
    const result = await client.submitJob(job)
    assert.equal(result.kind, 'accepted')
    const found = await client.getExecutionV3(result.executionId, caller, context.tenantId)
    assert.equal(found.kind, 'found')
    assert.equal(found.execution.status, 'failed')
    assert.equal(found.execution.error?.code, code)
    assert.ok(!found.execution.output)
    assert.equal(
      (
        await post('write-grants/' + writeId + '/complete', {
          sha256: digest(scenario === '原件' ? source : bytes),
        })
      ).status,
      409,
    )
  })
}

test('IC-003 其他命名空间不能读取、续签或取消派生单', async (t) => {
  const { sim, client, job } = await trimSetup(t, 'mp4', true)
  const accepted = await client.submitJob(job)
  assert.equal(accepted.kind, 'accepted')
  const id = accepted.executionId
  const namespace = 'other'
  const peer = clientFor(sim, namespace)
  const other = callerOf(namespace)
  const { tenantId } = context
  const found = await client.getExecutionV3(id, caller, tenantId)
  assert.equal(found.kind, 'found')
  const renewal = {
    contractVersion: job.contractVersion,
    context: { ...context, namespace },
    transfer: job.transfer,
  }
  assert.notEqual((await peer.getExecutionV3(id, other, tenantId)).kind, 'found')
  assert.notEqual((await peer.getUsageV3(found.execution.usageId, other, tenantId)).kind, 'found')
  assert.notEqual((await peer.renewExecutionV3(id, renewal, other, tenantId)).kind, 'renewed')
  assert.notEqual((await peer.cancelExecutionV3(id, other, tenantId)).kind, 'accepted')
  const results = await Promise.all([sim.completeUploaded(id), sim.completeUploaded(id)])
  assert.deepEqual(
    results.map((r) => r.status),
    ['succeeded', 'succeeded'],
  )
})

test('IC-003 499ms 不提交，派生授权无法识别时禁止受理和查单', async (t) => {
  const { client, job, sim } = await trimSetup(t)
  assert.equal(
    (await client.submitJob({ ...job, output: { ...job.output, startMs: 1501 } })).kind,
    'rejected',
  )
  const unknown = new PlatformMediaClient({
    baseUrl: sim.url,
    timeoutMs: 3000,
    authorization: () => 'opaque-test-token',
  })
  assert.equal((await unknown.submitJob(job)).kind, 'rejected')
  assert.equal(sim.executions.size, 0)
  const { contractVersion, idempotencyKey, operation } = job
  assert.equal((await client.submitJob(job)).kind, 'accepted')
  assert.notEqual(
    (await unknown.lookupJob({ contractVersion, idempotencyKey, operation, context })).kind,
    'found',
  )
})

const target = { maxBytes: 1000000, contentType: 'video/mp4', retentionClass: 'result' }
const renewPath = (grantId: string) => 'grants/' + encodeURIComponent(grantId) + '/renew'

async function grantOf(response: Response, status = 200) {
  assert.equal(response.status, status)
  return ((await response.json()) as { grant: WriteGrant }).grant
}

async function denied(response: Response, status: number, code: string) {
  assert.equal(response.status, status)
  const body = (await response.json()) as { code: string }
  assert.equal(body.code, code)
  assert.equal('grant' in body, false)
}

test('MP-002 写授权须按原归属续签，拒绝改参、跨域和无权限', async (t) => {
  const { post } = await setup(t)
  const old = await grantOf(await post('write-grants', target), 201)
  const path = renewPath(old.grantId)
  const next = await grantOf(await post(path, {}))
  assert.notEqual(old.grantId, next.grantId)
  assert.equal(next.writeId, old.writeId)
  assert.equal(new URL(next.url).protocol, 'http:')
  await denied(await post(path, { writeId: 'other' }), 400, 'INVALID_INPUT')
  await denied(await post(path, { maxBytes: 123 }), 400, 'INVALID_INPUT')
  await denied(await post(path, {}, { ownerNamespace: 'other' }), 403, 'RESOURCE_ACCESS_DENIED')
  await denied(await post(renewPath('missing'), {}), 403, 'RESOURCE_ACCESS_DENIED')
  await denied(await post(path, {}, { scope: 'storage.read' }), 403, 'SERVICE_SCOPE_FORBIDDEN')
})

test('IC-003 短授权过期后续签原写目标，原执行完成并回读，终态拒绝再签', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() })
  const {
    client,
    sim,
    job,
    post,
    read,
    assetVersionId,
    writeId,
    verify,
    grantId: original,
  } = await trimSetup(t, 'mp4', true)
  const accepted = await client.submitJob(job)
  assert.equal(accepted.kind, 'accepted')
  const id = accepted.executionId
  t.mock.timers.tick(31000)
  assert.equal((await sim.completeUploaded(id)).status, 'queued')
  const grant = await grantOf(await post(renewPath(original), {}))
  assert.notEqual(grant.grantId, original)
  assert.equal(grant.writeId, writeId)
  assert.equal(grant.maxBytes, target.maxBytes)
  assert.equal(grant.contentType, target.contentType)
  assert.equal(grant.method, 'PUT')
  assert.equal(new URL(grant.url).protocol, 'https:')
  const input = await read(assetVersionId)
  const transfer = {
    readGrants: [{ ...job.transfer.readGrants[0]!, url: input.url, expiresAt: input.expiresAt }],
    writeGrant: { ...job.transfer.writeGrant, url: grant.url, expiresAt: grant.expiresAt },
  }
  const renewed = await client.renewExecutionV3(
    id,
    { contractVersion: job.contractVersion, transfer, context },
    caller,
    context.tenantId,
  )
  assert.equal(renewed.kind, 'renewed')
  assert.equal((await sim.completeUploaded(id)).status, 'succeeded')
  await verify(writeId, video)
  await denied(await post(renewPath(grant.grantId), {}), 409, 'WRITE_NOT_OPEN')
  assert.equal(sim.submissionsFor(job.idempotencyKey).length, 1)
})

test('MP-002 续签链不能滑动延长首次授权的 60 秒上限', async (t) => {
  const start = Date.now()
  t.mock.timers.enable({ apis: ['Date'], now: start })
  const { post } = await setup(t)
  const old = await grantOf(await post('write-grants', target), 201)
  t.mock.timers.tick(45000)
  await denied(
    await fetch(old.url, { method: 'PUT', signal: AbortSignal.timeout(3000) }),
    403,
    'GRANT_EXPIRED',
  )
  const next = await grantOf(await post(renewPath(old.grantId), {}))
  assert.equal(Date.parse(next.expiresAt), start + 60000)
  t.mock.timers.tick(15000)
  await denied(await post(renewPath(next.grantId), {}), 403, 'GRANT_EXPIRED')
  await denied(await post(renewPath(old.grantId), {}), 403, 'GRANT_EXPIRED')
})

async function readGrantOf(response: Response) {
  const body: unknown = await response.json()
  assert.ok(isRecord(body) && isRecord(body.grant))
  const { url, grantId, versionId, purpose, method } = body.grant
  assert.ok(typeof url === 'string' && typeof grantId === 'string')
  return { url, grantId, versionId, purpose, method }
}

test('MP-002 派生 HTTPS 仅限当前桩与选中源，预览、上传和退出后仍用 HTTP', async (t) => {
  const { assets, assetVersionId, post, read } = await setup(t)
  const isolated = await setup(t)
  const protocol = ({ url }: { url: string }) => new URL(url).protocol
  const restore = assets.enableDeriveGrants(assetVersionId)
  try {
    assert.equal(protocol(await read(assetVersionId)), 'https:')
    assert.equal(protocol(await isolated.read(isolated.assetVersionId)), 'http:')
    const preview = await post('assets/' + assetVersionId + '/read-grants', { purpose: 'preview' })
    assert.equal(protocol(await readGrantOf(preview)), 'http:')
    const other = assets.seedUnregisteredVersion({
      ownerNamespace: context.namespace,
      contentType: 'audio/wav',
      fileName: 'test.wav',
      bytes: wav,
    })
    assert.equal(protocol(await read(other)), 'http:')
    const temp = await grantOf(await post('write-grants', { ...target, retentionClass: 'temp' }), 201)
    assert.equal(protocol(temp), 'http:')
    const foreign = await grantOf(await post('write-grants', target, { ownerNamespace: 'other' }), 201)
    assert.equal(protocol(foreign), 'http:')
    const created = await post('uploads', { fileName: 'video.mp4', contentType: 'video/mp4', byteSize: 123 })
    const body: unknown = await created.json()
    assert.ok(isRecord(body) && isRecord(body.upload) && isRecord(body.upload.uploadGrant))
    const { url } = body.upload.uploadGrant
    assert.ok(typeof url === 'string')
    assert.equal(protocol({ url }), 'http:')
    const id = new URL(url).pathname.split('/').at(-1)!
    await denied(await post(renewPath(id), {}), 400, 'INVALID_INPUT')
  } finally {
    restore()
  }
  assert.equal(protocol(await read(assetVersionId)), 'http:')
  assert.equal(protocol(await grantOf(await post('write-grants', target), 201)), 'http:')
})

test('MP-002 已撤销的写授权不得继续使用和续签，其他有效签名保留', async (t) => {
  const { assets, post } = await setup(t)
  const first = await grantOf(await post('write-grants', target), 201)
  const next = await grantOf(await post(renewPath(first.grantId), {}))
  const put = (grant: WriteGrant) =>
    fetch(grant.url, {
      method: 'PUT',
      headers: { 'content-type': target.contentType },
      body: new Uint8Array(video),
      signal: AbortSignal.timeout(3000),
      redirect: 'error',
    })
  assert.equal((await put(first)).status, 200)
  assets.revokeGrant(first.grantId)
  await denied(await put(first), 403, 'GRANT_INVALID')
  await denied(await post(renewPath(first.grantId), {}), 403, 'GRANT_INVALID')
  assert.equal((await put(next)).status, 200)
})

test('MP-002 读取授权续签绑定源版本和用途，失效资源拒绝', async (t) => {
  const { post, assets, assetVersionId } = await setup(t)
  const read = await post('assets/' + assetVersionId + '/read-grants', { purpose: 'transfer' })
  const old = await readGrantOf(read)
  const renewed = await post(renewPath(old.grantId), {})
  assert.equal(renewed.status, 200)
  const next = await readGrantOf(renewed)
  assert.notEqual(next.grantId, old.grantId)
  assert.equal(next.versionId, assetVersionId)
  assert.equal(next.purpose, 'transfer')
  assert.equal(next.method, 'GET')
  assert.ok(assets.markPendingDelete(assetVersionId))
  await denied(await post(renewPath(next.grantId), {}), 409, 'ASSET_VERSION_UNAVAILABLE')
})
