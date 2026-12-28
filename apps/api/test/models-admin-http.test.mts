import { price, assertPriceRejections } from './support/mp-005-price-scenarios.mts'
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  assertRecordedAdminRequest,
  closeAdminHttpContext,
  contextApi,
  startAdminHttpContext,
  ADMIN_PROFILE_KEY,
  type AdminHttpContext,
} from './support/mp-005-admin-http-context.mts'
import {
  assertNoLeak,
  createBody,
  credentialsOf,
  CREDENTIAL_KEYS,
  profileOf,
  profilesOf,
  PROFILE_KEYS,
  publishBody,
  publishOf,
  VERSION_KEYS,
  versionsOf,
  waitForModelLogs,
  type AdminCredential,
} from './support/mp-005-admin-test-support.mts'
import {
  capabilitiesOf,
  invocationOf,
  profileOf as capabilityProfileOf,
  submitBody,
  type InvocationView,
} from './support/mp-005-test-support.mts'
import { invalidInputBody } from './support/permissions-http-flow.mts'

let ctx: AdminHttpContext
let task1: InvocationView
let task2: InvocationView

const PROFILE_KEY = ADMIN_PROFILE_KEY

async function assertPublishAudit(trace: string): Promise<void> {
  const logs = await waitForModelLogs(ctx.harness, (entries) =>
    entries.some(
      (entry) =>
        entry.traceId === trace &&
        entry.event === 'models.audit' &&
        entry.action === 'models.profiles.publish' &&
        entry.outcome === 'ok' &&
        entry.profileKey === PROFILE_KEY &&
        entry.version === 1,
    ),
  )
  const audit = logs.find(
    (entry) =>
      entry.traceId === trace && entry.action === 'models.profiles.publish' && entry.outcome === 'ok',
  )
  assert.equal(audit?.actorId, ctx.actorId)
  assert.equal(audit?.name, '合成网页默认模型')
  assert.equal(audit?.authorizationState, undefined)
}

before(async () => {
  ctx = await startAdminHttpContext()
})

after(async () => {
  await closeAdminHttpContext(ctx)
})

test('SH-004 管理端创建配置返回草稿并发送管理员服务身份', async () => {
  const empty = await contextApi(ctx, '/profiles')
  assert.deepEqual(profilesOf(empty), [])
  const body = createBody(PROFILE_KEY, 'text.generate', ctx.configA, ' 合成网页默认模型 ')
  const response = await contextApi(ctx, '/profiles', {
    method: 'POST',
    body,
    headers: { 'x-trace-id': 'trace-sh004-create-01' },
  })
  const profile = profileOf(response, 201)
  assert.deepEqual(Object.keys(profile).sort(), PROFILE_KEYS)
  assert.equal(profile.profileKey, PROFILE_KEY)
  assert.equal(profile.purpose, 'text.generate')
  assert.equal(profile.displayName, '合成网页默认模型')
  assert.deepEqual(profile.draft, ctx.configA)
  assert.equal(profile.publishedVersion, null)
  assert.equal(profile.enabled, true)
  assert.deepEqual(profile.authorization, { state: 'active', authorized: true, expiresAt: null })
  assert.equal(profile.createdBy, ctx.actorId)
  assert.equal(profile.draftUpdatedBy, ctx.actorId)
  assertNoLeak(response, [ctx.ns])
  const record = ctx.harness.simulator.requests.at(-1)
  assertRecordedAdminRequest(ctx, record, 'POST', '/v1/models/profiles', 'trace-sh004-create-01')
  assert.deepEqual(record?.body, {
    profileKey: PROFILE_KEY,
    purpose: 'text.generate',
    displayName: '合成网页默认模型',
    config: ctx.configA,
  })
  const fetched = profileOf(await contextApi(ctx, `/profiles/${PROFILE_KEY}`))
  assert.deepEqual(fetched, profile)
})

test('SH-004 重复配置键返回冲突，凭据列表只含元数据', async () => {
  const duplicate = await contextApi(ctx, '/profiles', {
    method: 'POST',
    body: createBody(PROFILE_KEY, 'text.generate', ctx.configA),
  })
  assert.equal(duplicate.status, 409)
  assert.deepEqual(duplicate.body, { code: 'MODEL_PROFILE_EXISTS', message: '模型配置已存在' })
  const credentials = credentialsOf(await contextApi(ctx, '/credentials'))
  assert.deepEqual(
    credentials.map((item) => item.alias),
    ['vendor-a', 'vendor-b'],
  )
  for (const credential of credentials) {
    assert.deepEqual(Object.keys(credential).sort(), CREDENTIAL_KEYS)
  }
  assert.equal(credentials[0]?.provider, 'http')
  assert.equal(credentials[0]?.mode, 'encrypted')
  assert.equal(credentials[0]?.status, 'active')
  assert.match(credentials[0]?.fingerprint ?? '', /^[0-9a-f]{16}$/u)
  const response = await contextApi(ctx, '/credentials')
  assertNoLeak(response, [ctx.ns])
})

test('SH-004 发布初版后任务固定 v1 且记录发布审计', async () => {
  const trace = 'trace-sh004-publish-01'
  const first = publishOf(
    await contextApi(ctx, `/profiles/${PROFILE_KEY}/publish`, {
      method: 'POST',
      body: publishBody('初始版本'),
      headers: { 'x-trace-id': trace },
    }),
  )
  assert.equal(first.profile.publishedVersion, 1)
  assert.equal(first.version.version, 1)
  assert.equal(first.version.action, 'publish')
  assert.equal(first.version.sourceVersion, null)
  assert.deepEqual(Object.keys(first.version).sort(), VERSION_KEYS)
  assert.deepEqual(first.version.config, ctx.configA)
  assert.equal(first.version.changeSummary, '初始版本')
  assert.equal(first.version.actorId, ctx.actorId)
  assertRecordedAdminRequest(
    ctx,
    ctx.harness.simulator.requests.at(-1),
    'POST',
    `/v1/models/profiles/${PROFILE_KEY}/publish`,
    trace,
  )
  assert.deepEqual(ctx.harness.simulator.requests.at(-1)?.body, { changeSummary: '初始版本' })
  await assertPublishAudit(trace)
  task1 = invocationOf(
    await ctx.harness.api(ctx.sc, '/invocations', {
      method: 'POST',
      body: submitBody('sh004-task-1', { profileKey: PROFILE_KEY, parameters: { prompt: '旧任务' } }),
    }),
    202,
  )
  assert.equal(task1.configVersion, 1)
  assert.equal(task1.modelId, 'vendor-a-async-v1')
  assert.equal(task1.status, 'pending')
  assert.deepEqual(task1.parameters, {
    prompt: '旧任务',
    temperature: 0.2,
    maxTokens: 32,
    style: 'concise',
    stream: false,
  })
})

test('SH-004 改稿发布 v2 后新任务使用新模型，查单仍沿用原版本记录', async () => {
  const draft = profileOf(
    await contextApi(ctx, `/profiles/${PROFILE_KEY}`, { method: 'PUT', body: { config: ctx.configB } }),
  )
  assert.deepEqual(draft.draft, ctx.configB)
  assert.equal(draft.publishedVersion, 1)
  const capBefore = capabilityProfileOf(
    capabilitiesOf(await ctx.harness.api(ctx.sc, '/capabilities?purpose=text.generate')),
    PROFILE_KEY,
  )
  assert.equal(capBefore.configVersion, 1)
  assert.equal(capBefore.modelId, 'vendor-a-async-v1')
  const second = publishOf(
    await contextApi(ctx, `/profiles/${PROFILE_KEY}/publish`, {
      method: 'POST',
      body: publishBody('切换到 B'),
    }),
  )
  assert.equal(second.profile.publishedVersion, 2)
  assert.equal(second.version.version, 2)
  assert.equal(second.version.changeSummary, '切换到 B')
  assert.deepEqual(second.version.config, ctx.configB)
  task2 = invocationOf(
    await ctx.harness.api(ctx.sc, '/invocations', {
      method: 'POST',
      body: submitBody('sh004-task-2', { profileKey: PROFILE_KEY, parameters: { prompt: '新任务' } }),
    }),
    202,
  )
  assert.equal(task2.configVersion, 2)
  assert.equal(task2.modelId, 'vendor-b-sync-v2')
  assert.equal(task2.provider, 'mock')
  assert.equal(task2.credentialAlias, 'vendor-b')
  assert.equal(task2.status, 'succeeded')
  assert.deepEqual(task2.parameters, { prompt: '新任务', maxTokens: 64 })
  assert.deepEqual(task2.output, {
    text: 'synthetic:vendor-b-sync-v2:v2',
    parameters: { prompt: '新任务', maxTokens: 64 },
  })
  const oldLookup = invocationOf(await ctx.harness.api(ctx.sc, `/invocations/${task1.invocationId}`), 200)
  assert.equal(oldLookup.configVersion, 1)
  assert.equal(oldLookup.modelId, 'vendor-a-async-v1')
  assert.deepEqual(oldLookup.output, {
    text: 'synthetic:vendor-a-async-v1:v1',
    parameters: { prompt: '旧任务', temperature: 0.2, maxTokens: 32, style: 'concise', stream: false },
  })
  const doneLookup = invocationOf(await ctx.harness.api(ctx.sc, `/invocations/${task2.invocationId}`), 200)
  assert.equal(doneLookup.configVersion, 2)
  assert.equal(doneLookup.modelId, 'vendor-b-sync-v2')
})

test('SH-004 管理响应剥离模拟中台注入的密钥与额外字段', async () => {
  const marker = 'INJECTED_ADMIN_SECRET_7c31'
  ctx.harness.simulator.setAdminExtra({
    profile: { secret: marker, ownerNamespace: 'leaked-namespace' },
    draft: {
      secret: `${marker}_draft`,
      providerOptions: {
        endpoint: 'https://synthetic.invalid/v1',
        apiKey: `${marker}_api_key`,
        nested: { token: `${marker}_token`, keep: 'safe-value' },
      },
    },
    credential: { secret: `${marker}_cred`, ciphertext: `${marker}_cipher`, iv: `${marker}_iv` },
  })
  const profileResponse = await contextApi(ctx, `/profiles/${PROFILE_KEY}`)
  const profile = profileOf(profileResponse)
  assertNoLeak(profileResponse, [marker, 'leaked-namespace', ctx.ns])
  assert.deepEqual(Object.keys(profile).sort(), PROFILE_KEYS)
  assert.equal('secret' in profile, false)
  assert.deepEqual(profile.draft.providerOptions, {
    endpoint: 'https://synthetic.invalid/v1',
    nested: { keep: 'safe-value' },
  })
  const listResponse = await contextApi(ctx, '/profiles')
  profilesOf(listResponse)
  assertNoLeak(listResponse, [marker, 'leaked-namespace', ctx.ns])
  const versionsResponse = await contextApi(ctx, `/profiles/${PROFILE_KEY}/versions`)
  const versions = versionsOf(versionsResponse)
  assertNoLeak(versionsResponse, [marker, 'leaked-namespace', ctx.ns])
  for (const version of versions) {
    assert.deepEqual(version.config.providerOptions, {
      endpoint: 'https://synthetic.invalid/v1',
      nested: { keep: 'safe-value' },
    })
    assert.equal('secret' in version.config, false)
  }
  const credentialsResponse = await contextApi(ctx, '/credentials')
  const credentials = credentialsOf(credentialsResponse)
  assertNoLeak(credentialsResponse, [marker, ctx.ns])
  for (const credential of credentials) {
    assert.deepEqual(Object.keys(credential).sort(), CREDENTIAL_KEYS)
  }
  ctx.harness.simulator.setAdminExtra(undefined)
})

test('SH-004 配置键格式非法由本地拒绝并记录拒绝审计', async () => {
  const before = ctx.harness.simulator.requests.length
  const response = await contextApi(ctx, '/profiles/bad%20key', {
    headers: { 'x-trace-id': 'trace-sh004-badkey-01' },
  })
  assert.equal(response.status, 400, response.text)
  assert.deepEqual(response.body, invalidInputBody)
  assert.equal(ctx.harness.simulator.requests.length, before)
  const traceId = 'trace-sh004-badkey-01'
  const logs = await waitForModelLogs(ctx.harness, (entries) =>
    entries.some(
      (entry) =>
        entry.traceId === traceId &&
        entry.event === 'models.audit' &&
        entry.outcome === 'denied' &&
        entry.reason === 'invalid_input',
    ),
  )
  assert.ok(
    logs.some(
      (entry) => entry.traceId === traceId && entry.event === 'access.decision' && entry.outcome === 'denied',
    ),
  )
})

test('MP-005-C 平台管理员可创建、轮换与吊销共享凭据且响应和日志零密钥泄露', async () => {
  const createSecret = 'SYNTHETIC_CRED_SECRET_mp005c_create'
  const rotateSecret = 'SYNTHETIC_CRED_SECRET_mp005c_rotate'
  const created = await contextApi(ctx, '/credentials', {
    method: 'POST',
    body: { alias: 'vendor-c', provider: 'http', mode: 'encrypted', secret: createSecret },
    headers: { 'x-trace-id': 'trace-mp005c-cred-create' },
  })
  assert.equal(created.status, 201, created.text)
  const createdView = (created.body as { status: string; credential: AdminCredential }).credential
  assert.deepEqual(Object.keys(createdView).sort(), CREDENTIAL_KEYS)
  assert.equal(createdView.alias, 'vendor-c')
  assert.equal(createdView.status, 'active')
  assertNoLeak(created, [createSecret, ctx.ns])
  assertRecordedAdminRequest(
    ctx,
    ctx.harness.simulator.requests.at(-1),
    'POST',
    '/v1/models/credentials',
    'trace-mp005c-cred-create',
  )

  const rotated = await contextApi(ctx, '/credentials/vendor-c/rotate', {
    method: 'POST',
    body: { mode: 'encrypted', secret: rotateSecret },
    headers: { 'x-trace-id': 'trace-mp005c-cred-rotate' },
  })
  assert.equal(rotated.status, 200, rotated.text)
  const rotatedView = (rotated.body as { status: string; credential: AdminCredential }).credential
  assert.equal(rotatedView.status, 'active')
  assert.notEqual(rotatedView.fingerprint, createdView.fingerprint)
  assertNoLeak(rotated, [createSecret, rotateSecret, ctx.ns])

  const revoked = await contextApi(ctx, '/credentials/vendor-c/revoke', {
    method: 'POST',
    body: {},
    headers: { 'x-trace-id': 'trace-mp005c-cred-revoke' },
  })
  assert.equal(revoked.status, 200, revoked.text)
  const revokedView = (revoked.body as { status: string; credential: AdminCredential }).credential
  assert.equal(revokedView.status, 'revoked')
  assertNoLeak(revoked, [createSecret, rotateSecret, ctx.ns])

  const output = ctx.harness.output()
  assert.ok(!output.includes(createSecret), '日志不得包含创建凭据明文')
  assert.ok(!output.includes(rotateSecret), '日志不得包含轮换凭据明文')
})

test('MP-VIDEO-PRICE 仅平台管理员可读写视频估价，拒绝伪造来源与非法单位', async () => {
  await assertPriceRejections(ctx)
  const trace = 'trace-estimate-1'
  const result = await contextApi(ctx, '/prices', {
    method: 'POST',
    body: price,
    headers: { 'x-trace-id': trace },
  })
  assert.equal(result.status, 200)
  assertRecordedAdminRequest(
    ctx,
    ctx.harness.simulator.requests.at(-1),
    'POST',
    '/v1/models/cost/prices',
    trace,
  )
  assert.equal((await contextApi(ctx, '/prices', { method: 'POST', body: price })).status, 200)
  assert.equal(
    (await contextApi(ctx, '/prices', { method: 'POST', body: { ...price, perUnits: 2 } })).status,
    409,
  )
  const history = await contextApi(ctx, '/prices?profileKey=video-main')
  assert.equal(history.status, 200)
  assertNoLeak(history, [ctx.ns, 'synthetic-secret'])
  const logs = await waitForModelLogs(ctx.harness, (entries) =>
    entries.some(
      (entry) =>
        entry.traceId === trace && entry.action === 'models.prices.publish' && entry.outcome === 'ok',
    ),
  )
  assert.ok(
    logs.some(
      (entry) =>
        entry.traceId === trace && entry.actorId === ctx.actorId && entry.priceVersion === price.priceVersion,
    ),
  )
})
