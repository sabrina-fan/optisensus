import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  assertRecordedAdminRequest,
  closeAdminHttpContext,
  contextApi,
  startAdminHttpContext,
  ADMIN_PROFILE_KEY,
  PLATFORM_ADMIN_ACTOR,
  type AdminHttpContext,
} from './support/mp-005-admin-http-context.mts'
import {
  createBody,
  profileOf,
  profilesOf,
  publishBody,
  publishOf,
  rollbackBody,
  VERSION_KEYS,
  versionsOf,
} from './support/mp-005-admin-test-support.mts'
import {
  capabilitiesOf,
  invocationOf,
  profileOf as capabilityProfileOf,
  submitBody,
  type InvocationView,
} from './support/mp-005-test-support.mts'
import type { ActiveAccount } from './support/permissions-http-flow.mts'

let ctx: AdminHttpContext
let member: ActiveAccount
let task1: InvocationView
let task2: InvocationView
let task3: InvocationView

const PROFILE_KEY = ADMIN_PROFILE_KEY

async function submitTask(key: string, prompt: string, cookie?: string): Promise<InvocationView> {
  return invocationOf(
    await ctx.harness.api(ctx.sc, '/invocations', {
      ...(cookie === undefined ? {} : { cookie }),
      method: 'POST',
      body: submitBody(key, { profileKey: PROFILE_KEY, parameters: { prompt } }),
    }),
    202,
  )
}

before(async () => {
  ctx = await startAdminHttpContext()
  profileOf(
    await contextApi(ctx, '/profiles', {
      method: 'POST',
      body: createBody(PROFILE_KEY, 'text.generate', ctx.configA, '合成网页默认模型'),
    }),
    201,
  )
  publishOf(
    await contextApi(ctx, `/profiles/${PROFILE_KEY}/publish`, {
      method: 'POST',
      body: publishBody('初始版本'),
    }),
  )
  task1 = await submitTask('sh004-task-1', '旧任务')
  profileOf(
    await contextApi(ctx, `/profiles/${PROFILE_KEY}`, {
      method: 'PUT',
      body: { config: ctx.configB },
    }),
  )
  publishOf(
    await contextApi(ctx, `/profiles/${PROFILE_KEY}/publish`, {
      method: 'POST',
      body: publishBody('切换到 B'),
    }),
  )
  task2 = await submitTask('sh004-task-2', '新任务')
  member = await ctx.harness.addMember(ctx.sc)
})

after(async () => {
  await closeAdminHttpContext(ctx)
})

function assertRollbackVersion(rolled: ReturnType<typeof publishOf>): void {
  assert.equal(rolled.profile.publishedVersion, 3)
  assert.deepEqual(rolled.profile.draft, ctx.configB)
  assert.equal(rolled.version.version, 3)
  assert.equal(rolled.version.action, 'rollback')
  assert.equal(rolled.version.sourceVersion, 1)
  assert.deepEqual(rolled.version.config, ctx.configA)
  assert.equal(rolled.version.changeSummary, '回退 A 版本')
  assert.equal(rolled.version.actorId, PLATFORM_ADMIN_ACTOR)
}

async function assertTasksFixedAfterRollback(): Promise<void> {
  const doneTask2 = invocationOf(await ctx.harness.api(ctx.sc, `/invocations/${task2.invocationId}`), 200)
  assert.equal(doneTask2.configVersion, 2)
  assert.equal(doneTask2.modelId, 'vendor-b-sync-v2')
  assert.deepEqual(doneTask2.output, task2.output)
  const doneTask1 = invocationOf(await ctx.harness.api(ctx.sc, `/invocations/${task1.invocationId}`), 200)
  assert.equal(doneTask1.configVersion, 1)
  assert.deepEqual(doneTask1.output, {
    text: 'synthetic:vendor-a-async-v1:v1',
    parameters: { prompt: '旧任务', temperature: 0.2, maxTokens: 32, style: 'concise', stream: false },
  })
  const doneTask3 = invocationOf(await ctx.harness.api(ctx.sc, `/invocations/${task3.invocationId}`), 200)
  assert.equal(doneTask3.configVersion, 3)
  assert.equal(doneTask3.modelId, 'vendor-a-async-v1')
  assert.equal((doneTask3.output as { text?: string }).text, 'synthetic:vendor-a-async-v1:v3')
}

test('SH-004 回退生成新版本且不改草稿，旧任务保持原版本与新任务回退版本', async () => {
  const trace = 'trace-sh004-rollback-01'
  const rolled = publishOf(
    await contextApi(ctx, `/profiles/${PROFILE_KEY}/rollback`, {
      method: 'POST',
      body: rollbackBody(1, '回退 A 版本'),
      headers: { 'x-trace-id': trace },
    }),
  )
  assertRollbackVersion(rolled)
  assertRecordedAdminRequest(
    ctx,
    ctx.harness.simulator.requests.at(-1),
    'POST',
    `/v1/models/profiles/${PROFILE_KEY}/rollback`,
    trace,
  )
  assert.deepEqual(ctx.harness.simulator.requests.at(-1)?.body, {
    targetVersion: 1,
    changeSummary: '回退 A 版本',
  })
  task3 = await submitTask('sh004-task-3', '回退任务')
  assert.equal(task3.configVersion, 3)
  assert.equal(task3.modelId, 'vendor-a-async-v1')
  assert.equal(task3.status, 'pending')
  await assertTasksFixedAfterRollback()
  const versions = versionsOf(await contextApi(ctx, `/profiles/${PROFILE_KEY}/versions`))
  assert.deepEqual(
    versions.map((item) => [item.version, item.action, item.sourceVersion, item.changeSummary]),
    [
      [3, 'rollback', 1, '回退 A 版本'],
      [2, 'publish', null, '切换到 B'],
      [1, 'publish', null, '初始版本'],
    ],
  )
  assert.deepEqual(versions[2]?.config, ctx.configA)
  assert.deepEqual(versions[1]?.config, ctx.configB)
  assert.deepEqual(versions[0]?.config, ctx.configA)
  for (const version of versions) {
    assert.deepEqual(Object.keys(version).sort(), VERSION_KEYS)
    assert.equal(version.actorId, PLATFORM_ADMIN_ACTOR)
  }
})

async function capabilityOf(profileKey: string) {
  return capabilityProfileOf(
    capabilitiesOf(await ctx.harness.api(ctx.sc, '/capabilities?purpose=text.generate')),
    profileKey,
  )
}

test('SH-004 列表按用途过滤，停用与启用影响能力与成员调用', async () => {
  const filtered = profilesOf(await contextApi(ctx, '/profiles?purpose=text.generate'))
  assert.deepEqual(
    filtered.map((item) => item.profileKey),
    [PROFILE_KEY],
  )
  assert.deepEqual(profilesOf(await contextApi(ctx, '/profiles?purpose=vision.analyze')), [])
  assert.equal((await contextApi(ctx, '/profiles?purpose=Text%20Generate')).status, 400)
  const disabled = profileOf(
    await contextApi(ctx, `/profiles/${PROFILE_KEY}/disable`, { method: 'POST', body: {} }),
  )
  assert.equal(disabled.enabled, false)
  assert.deepEqual(ctx.harness.simulator.requests.at(-1)?.body, {})
  const capDisabled = await capabilityOf(PROFILE_KEY)
  assert.equal(capDisabled.available, false)
  assert.equal(capDisabled.unavailableReason, 'MODEL_PROFILE_DISABLED')
  const denied = await ctx.harness.api(ctx.sc, '/invocations', {
    cookie: member.cookie,
    method: 'POST',
    body: submitBody('sh004-disabled', { profileKey: PROFILE_KEY, parameters: { prompt: '停用' } }),
  })
  assert.equal(denied.status, 403)
  assert.deepEqual(denied.body, { code: 'MODEL_PROFILE_DISABLED', message: '模型已停用' })
  const enabled = profileOf(
    await contextApi(ctx, `/profiles/${PROFILE_KEY}/enable`, { method: 'POST', body: {} }),
  )
  assert.equal(enabled.enabled, true)
})

test('SH-004 撤销、恢复与过期授权影响能力与成员调用', async () => {
  const revoked = profileOf(
    await contextApi(ctx, `/profiles/${PROFILE_KEY}/authorization`, {
      method: 'POST',
      body: { state: 'revoked' },
    }),
  )
  assert.deepEqual(revoked.authorization, { state: 'revoked', authorized: false, expiresAt: null })
  const capRevoked = await capabilityOf(PROFILE_KEY)
  assert.equal(capRevoked.available, false)
  assert.equal(capRevoked.unavailableReason, 'MODEL_AUTHORIZATION_REVOKED')
  const denied = await ctx.harness.api(ctx.sc, '/invocations', {
    cookie: member.cookie,
    method: 'POST',
    body: submitBody('sh004-revoked', { profileKey: PROFILE_KEY, parameters: { prompt: '撤销' } }),
  })
  assert.equal(denied.status, 403)
  assert.deepEqual(denied.body, { code: 'MODEL_AUTHORIZATION_REVOKED', message: '模型授权已撤销' })
  const future = new Date(Date.now() + 3_600_000).toISOString()
  const active = profileOf(
    await contextApi(ctx, `/profiles/${PROFILE_KEY}/authorization`, {
      method: 'POST',
      body: { state: 'active', expiresAt: future },
    }),
  )
  assert.equal(active.authorization.state, 'active')
  assert.equal(active.authorization.authorized, true)
  assert.equal(active.authorization.expiresAt, future)
  const memberSubmit = await submitTask('sh004-member-ok', '授权', member.cookie)
  assert.equal(memberSubmit.configVersion, 3)
  assert.equal(memberSubmit.modelId, 'vendor-a-async-v1')
  const expired = profileOf(
    await contextApi(ctx, `/profiles/${PROFILE_KEY}/authorization`, {
      method: 'POST',
      body: { state: 'active', expiresAt: '2020-01-01T00:00:00Z' },
    }),
  )
  assert.equal(expired.authorization.authorized, false)
  const capExpired = await capabilityOf(PROFILE_KEY)
  assert.equal(capExpired.unavailableReason, 'MODEL_AUTHORIZATION_EXPIRED')
  const restored = profileOf(
    await contextApi(ctx, `/profiles/${PROFILE_KEY}/authorization`, {
      method: 'POST',
      body: { state: 'active' },
    }),
  )
  assert.deepEqual(restored.authorization, { state: 'active', authorized: true, expiresAt: null })
})
