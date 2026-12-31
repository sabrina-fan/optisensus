import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { test, type TestContext } from 'node:test'
import { startFaultProxy } from '../../../tools/dev/recovery/proxy.mts'
import { PlatformMediaClient } from '../src/mp-003-client.ts'
import { simulatorToken } from './support/mp-003-simulator.mts'
import { caller, context, trimSetup, digest, source } from './support/mp-003-simulator-derive-fixtures.mts'
import { completePlatformWrite, type WriteGrantRequester } from '../src/asset-preview-write-platform.ts'
import { signServiceToken } from '../../../tools/dev/integration/jwt.mts'
import { identityConfig, privatePem } from './support/identity-http-fixtures.mts'

type Fixture = Awaited<ReturnType<typeof trimSetup>>

async function crashSubmitter(t: TestContext, { sim, job }: Fixture) {
  const proxy = await startFaultProxy(sim.url)
  t.after(() => proxy.close())
  const token = simulatorToken({
    ...context,
    environment: 'test',
    ownerNamespace: context.namespace,
    scope: 'media.execute',
  })
  const child = fork(new URL('./support/back-recovery-submit.mts', import.meta.url), [], {
    execArgv: [],
    timeout: 6000,
    env: { NODE_ENV: 'test' },
  })
  const exit = once(child, 'exit')
  proxy.dropAfterNextForward({ method: 'POST', pathPrefix: '/v3/media/jobs' })
  child.send({ baseUrl: proxy.url, token, job })
  assert.deepEqual(await exit, [null, 'SIGKILL'])
  assert.equal(proxy.requests[0]?.action, 'drop-after-forward')
  assert.equal(proxy.requests[0]?.upstreamStatus, 202)
  const client = new PlatformMediaClient({ baseUrl: proxy.url, authorization: () => token, timeoutMs: 3000 })
  const { contractVersion, operation, idempotencyKey } = job
  const lookup = { contractVersion, operation, idempotencyKey, context }
  proxy.setMode('offline')
  assert.deepEqual(await client.lookupJob(lookup), { kind: 'unknown', mayAutoResubmit: false })
  assert.equal(proxy.requests.at(-1)?.action, 'offline')
  proxy.setMode('pass')
  const result = await client.lookupJob(lookup)
  assert.equal(result.kind, 'found')
  assert.equal(result.execution.status, 'queued')
  return { client, proxy, execution: result.execution }
}

function storageRequester(baseUrl: string): WriteGrantRequester {
  return {
    async request(method, path, actor, body) {
      assert.equal(method, 'POST')
      const { token } = signServiceToken({
        ...identityConfig,
        ...actor,
        clientId: context.clientId,
        tenantId: context.tenantId,
        environment: 'test',
        scope: 'storage.write',
        privateKeyPem: privatePem,
      })
      const result = await fetch(baseUrl + path, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(3000),
      })
      assert.equal(result.status, 200)
      return (await result.json()) as Record<string, unknown>
    },
  }
}

async function recoverWrite(t: TestContext, env: Fixture) {
  const { assets, writeId, bytes, post } = env
  const proxy = await startFaultProxy(assets.url)
  t.after(() => proxy.close())
  const store = storageRequester(proxy.url)
  const complete = () => completePlatformWrite(store, caller, writeId, { sha256: digest(bytes) })
  proxy.dropAfterNextForward({ method: 'POST', pathPrefix: '/v1/storage/write-grants/' })
  await assert.rejects(complete, TypeError)
  assert.equal(proxy.requests[0]?.action, 'drop-after-forward')
  assert.equal(proxy.requests[0]?.upstreamStatus, 201)
  const recovered = await complete()
  assert.equal(recovered.version.sha256, digest(bytes))
  assert.equal(recovered.version.byteSize, bytes.length)
  assert.notEqual(recovered.version.versionId, env.assetVersionId)
  const conflict = await post('write-grants/' + writeId + '/complete', { sha256: digest(source) })
  assert.equal(conflict.status, 409)
  assert.deepEqual(await complete(), recovered)
  return recovered.version.versionId
}

async function readBytes(env: Fixture, version: string) {
  const grant = await env.read(version)
  const url = new URL(grant.url)
  assert.equal(url.host, new URL(env.assets.url).host)
  // 派生授权使用 HTTPS 地址，测试桩在同一回环端口接收明文请求。
  url.protocol = 'http:'
  const response = await fetch(url, { signal: AbortSignal.timeout(3000), redirect: 'error' })
  assert.equal(response.status, 200)
  return Buffer.from(await response.arrayBuffer())
}

async function checkUsage(env: Fixture, session: Awaited<ReturnType<typeof crashSubmitter>>) {
  const { client, execution, proxy } = session
  const { executionId, usageId } = execution
  const usage = () => client.getUsageV3(usageId, caller, context.tenantId)
  proxy.setMode('offline')
  assert.deepEqual(await usage(), { kind: 'error', status: null, code: 'UNAVAILABLE', retryable: true })
  proxy.setMode('pass')
  const expected = {
    kind: 'found',
    usage: { executionId, usageId, assetVersionId: env.assetVersionId, state: 'settled', quantity: 1 },
  }
  assert.deepEqual(await usage(), expected)
  assert.deepEqual(await client.submitJob(env.job), { kind: 'accepted', executionId })
  assert.deepEqual(await usage(), expected)
  assert.equal(env.sim.submissionsFor(env.job.idempotencyKey).length, 2)
  assert.equal(env.sim.executions.size, 1)
  const final = await client.getExecutionV3(executionId, caller, context.tenantId)
  assert.equal(final.kind, 'found')
  assert.equal(final.execution.usageId, usageId)
  assert.equal(final.execution.status, 'succeeded')
  assert.equal(final.execution.output?.objectVersion, env.writeId)
}

test('QA-RECOVERY 提交宕机后查原单，确认回执丢失、读流中断与用量重放', async (t) => {
  const env = await trimSetup(t, 'wav', true)
  const session = await crashSubmitter(t, env)
  const { execution, client } = session
  const usage = await client.getUsageV3(execution.usageId, caller, context.tenantId)
  assert.equal(usage.kind, 'found')
  assert.equal(usage.usage.state, 'reserved')
  assert.equal(usage.usage.quantity, 0)
  assert.equal(env.sim.submissionsFor(env.job.idempotencyKey).length, 1)
  assert.equal((await env.sim.completeUploaded(execution.executionId)).status, 'succeeded')
  const version = await recoverWrite(t, env)
  env.assets.corruptNextRead('midstream-drop')
  await assert.rejects(readBytes(env, version), TypeError)
  assert.deepEqual(await readBytes(env, env.assetVersionId), source)
  assert.deepEqual(await readBytes(env, version), env.bytes)
  await checkUsage(env, session)
  t.diagnostic(
    JSON.stringify({
      source: digest(source),
      output: digest(env.bytes),
      bytes: env.bytes.length,
      media: session.proxy.requests.map((r) => [r.method, r.action, r.upstreamStatus]),
    }),
  )
})

test('QA-RECOVERY 取消回执丢失后重放，迟到写入不能消耗已释放用量', async (t) => {
  const env = await trimSetup(t, 'mp4', true)
  const { client, execution, proxy } = await crashSubmitter(t, env)
  const { executionId, usageId } = execution
  const cancel = () => client.cancelExecutionV3(executionId, caller, context.tenantId)
  proxy.dropAfterNextForward({ method: 'POST', pathPrefix: '/v3/executions/' + executionId + '/cancel' })
  assert.deepEqual(await cancel(), { kind: 'error', status: null, code: 'UNAVAILABLE', retryable: true })
  assert.equal(proxy.requests.at(-1)?.upstreamStatus, 202)
  const recovered = await client.getExecutionV3(executionId, caller, context.tenantId)
  assert.equal(recovered.kind, 'found')
  assert.equal(recovered.execution.status, 'cancelled')
  assert.equal(recovered.execution.output, undefined)
  const released = {
    kind: 'found',
    usage: { executionId, usageId, assetVersionId: env.assetVersionId, state: 'released', quantity: 0 },
  }
  assert.deepEqual(await client.getUsageV3(usageId, caller, context.tenantId), released)
  assert.equal((await cancel()).kind, 'accepted')
  assert.equal((await env.sim.completeUploaded(executionId)).status, 'cancelled')
  const denied = await env.post('write-grants/' + env.writeId + '/complete', { sha256: digest(env.bytes) })
  assert.equal(denied.status, 409)
  assert.deepEqual(await client.getUsageV3(usageId, caller, context.tenantId), released)
  assert.equal(env.sim.submissionsFor(env.job.idempotencyKey).length, 1)
  assert.deepEqual(await readBytes(env, env.assetVersionId), source)
})
