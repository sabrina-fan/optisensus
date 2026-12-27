import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { test, type TestContext } from 'node:test'
import { signServiceToken } from '../../../tools/dev/integration/jwt.mts'
import { identityConfig, privatePem, publicKey } from './support/identity-http-fixtures.mts'
import { startAssetsPlatformStub } from './support/assets-platform-stub.mts'
import { simulatorContractGrant } from './support/mp-003-simulator-grants.mts'
import { PlatformMediaClient } from '../src/mp-003-client.ts'
import { startMp003Simulator } from './support/mp-003-simulator.mts'
import { syntheticVideo } from './support/jm-008-reference-http-media.mts'
import { wavBytes } from './support/jm-013-segment-review-media.mts'
import { audioM4a, clientFor, callerOf } from './support/mp003-v3-fixtures.mts'
import { validateMediaOutputForRequest } from '../src/mp-003-contract.ts'

const { context } = audioM4a
const caller = callerOf(context.namespace)
const source = syntheticVideo({ width: 480, height: 270, seconds: 2, color: 'blue', audioHz: 440 })
const wav = wavBytes(440, 2)
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const probe = {
  durationPts: 180000,
  firstPts: 7200,
  timeBaseNumerator: 1,
  timeBaseDenominator: 90000,
  width: 480,
  height: 270,
  hasAudio: true,
  videoCodec: 'h264',
}

async function setup(t: TestContext) {
  const config = {
    ...identityConfig,
    clientId: context.clientId,
    tenantId: context.tenantId,
    ownerNamespace: context.namespace,
    environment: 'test',
  }
  const assets = await startAssetsPlatformStub({ ...config, publicKey })
  t.after(() => assets.close())
  const sim = await startMp003Simulator({ allowLoopbackHttpGrants: true })
  t.after(() => sim.close())
  const client = clientFor(sim, context.namespace, 3000)
  const assetVersionId = assets.seedUnregisteredVersion({
    ownerNamespace: context.namespace,
    bytes: source,
    contentType: 'video/mp4',
    fileName: 'source.mp4',
  })
  sim.setProbe(assetVersionId, probe)
  async function post(path: string, body: unknown) {
    const { token } = signServiceToken({
      ...config,
      actorId: context.actorId,
      scope: 'storage.read storage.write',
      privateKeyPem: privatePem,
    })
    return fetch(assets.url + '/v1/storage/' + path, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
      redirect: 'error',
    })
  }
  return { client, sim, assetVersionId, post, ...storage(assets, assetVersionId, post) }
}

function storage(
  assets: Awaited<ReturnType<typeof startAssetsPlatformStub>>,
  assetVersionId: string,
  post: (path: string, body: unknown) => Promise<Response>,
) {
  async function read(id: string) {
    const res = await post('assets/' + id + '/read-grants', { purpose: 'transfer' })
    assert.equal(res.status, 201)
    return ((await res.json()) as { grant: { url: string; expiresAt: string } }).grant
  }
  async function grants(contentType: 'video/mp4' | 'audio/wav') {
    const res = await post('write-grants', { contentType, maxBytes: 1000000, retentionClass: 'result' })
    assert.equal(res.status, 201)
    const {
      grant: { url, expiresAt, writeId },
    } = (await res.json()) as { grant: { url: string; expiresAt: string; writeId: string } }
    const input = await read(assetVersionId)
    const transfer = {
      readGrants: [
        {
          role: 'source' as const,
          url: input.url,
          expiresAt: input.expiresAt,
          objectVersion: assetVersionId,
          byteSize: source.length,
          sha256: digest(source),
        },
      ],
      writeGrant: { url, expiresAt, maxBytes: 1000000, contentType },
    }
    return { transfer, writeId }
  }
  async function verify(writeId: string, bytes: Buffer) {
    const res = await post('write-grants/' + writeId + '/complete', { sha256: digest(bytes) })
    assert.equal(res.status, 201)
    const { version } = (await res.json()) as { version: { versionId: string } }
    assert.notEqual(version.versionId, assetVersionId)
    const grant = await read(version.versionId)
    const stored = await fetch(grant.url, { signal: AbortSignal.timeout(3000), redirect: 'error' })
    assert.deepEqual(Buffer.from(await stored.arrayBuffer()), bytes)
    assert.equal(assets.version(assetVersionId)?.sha256, digest(source))
  }
  return { grants, verify }
}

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

const video = syntheticVideo({ width: 480, height: 270, seconds: 0.5, color: 'blue', audioHz: 440 })

async function trimSetup(t: TestContext, format: 'mp4' | 'wav' = 'mp4', hold = false) {
  const env = await setup(t)
  const { assetVersionId, sim } = env
  const { transfer, writeId } = await env.grants(format === 'mp4' ? 'video/mp4' : 'audio/wav')
  useContractUrls(transfer)
  const output = { format, startMs: 1500, endMs: 2000 }
  const bytes = format === 'mp4' ? video : wavBytes(440, 0.5)
  sim.setDeriveFixture(assetVersionId, { output, bytes, hold })
  const job = {
    contractVersion: '0.3.2',
    context,
    assetVersionId,
    idempotencyKey: 'cut-1',
    operation: 'media.trim',
    output,
    transfer,
  } as const
  return { ...env, job, bytes, writeId }
}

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

function useContractUrls(transfer: { readGrants: { url: string }[]; writeGrant: { url: string } }) {
  for (const grant of [...transfer.readGrants, transfer.writeGrant])
    grant.url = simulatorContractGrant(grant.url)
}

test('IC-003 续签校验版本与来源，丢授权后按原执行写进新目标', async (t) => {
  const { sim, client, job, verify, grants, post, writeId } = await trimSetup(t, 'mp4', true)
  const result = await client.submitJob(job)
  assert.equal(result.kind, 'accepted')
  const id = result.executionId
  sim.loseGrants(id)
  const next = await grants('video/mp4')
  useContractUrls(next.transfer)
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
