import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import {
  modelsPath,
  startModelHarness,
  type ModelHarness,
  type ModelScenario,
} from './support/mp-005-harness.mts'
import {
  assertNoLeak,
  baseAdminConfig,
  createBody,
  profileOf,
  publishBody,
  publishOf,
  waitForModelLogs,
} from './support/mp-005-admin-test-support.mts'
import { capabilitiesOf, invocationOf, seedCredential, submitBody } from './support/mp-005-test-support.mts'
import {
  roleForbiddenBody,
  workbenchForbiddenBody,
  type ActiveAccount,
} from './support/permissions-http-flow.mts'
import type { ApiResponse } from './support/identity-http-client.mts'

let harness: ModelHarness
let sc: ModelScenario
let ns: string
let member: ActiveAccount
let viewer: ActiveAccount

const ALLOWED = 'allowed-default'
const REVOKED = 'revoked-model'

function adminApi(options: Parameters<ModelHarness['api']>[2] = {}, suffix: string) {
  return harness.api(sc, `/admin${suffix}`, options)
}

function assertRoleDenied(response: ApiResponse, expectedRequests: number): void {
  assert.equal(response.status, 403, response.text)
  assert.deepEqual(response.body, roleForbiddenBody)
  assertNoLeak(response, [ns, member.cookie, member.email, viewer.cookie, viewer.email])
  assert.equal(harness.simulator.requests.length, expectedRequests)
}

async function createPublished(ownerSuffix: string, config: typeof configBase): Promise<void> {
  profileOf(
    await adminApi({ method: 'POST', body: createBody(ownerSuffix, 'text.generate', config) }, '/profiles'),
    201,
  )
  publishOf(
    await adminApi({ method: 'POST', body: publishBody('初始版本') }, `/profiles/${ownerSuffix}/publish`),
  )
}

const configBase = baseAdminConfig()

before(async () => {
  harness = await startModelHarness()
  sc = await harness.newScenario('ic')
  ns = sc.group.namespace
  seedCredential(harness.simulator, ns, 'vendor-a')
  await createPublished(ALLOWED, { ...configBase, modelId: 'vendor-a-async-v1' })
  await createPublished(REVOKED, { ...configBase, modelId: 'vendor-a-async-v2' })
  profileOf(
    await adminApi({ method: 'POST', body: { state: 'revoked' } }, `/profiles/${REVOKED}/authorization`),
  )
  member = await harness.addMember(sc)
  viewer = await harness.addViewer(sc)
})

after(async () => {
  await harness?.close()
})

type AdminRoute = { suffix: string; method: 'GET' | 'POST' | 'PUT'; body?: unknown }

async function assertRouteRoleDenied(
  actor: ActiveAccount,
  route: AdminRoute,
  trace: string,
  requestsBefore: number,
): Promise<void> {
  const response = await harness.api(sc, `/admin${route.suffix}`, {
    cookie: actor.cookie,
    method: route.method,
    ...(route.body === undefined ? {} : { body: route.body }),
    headers: { 'x-trace-id': trace },
  })
  assertRoleDenied(response, requestsBefore)
  const logs = await waitForModelLogs(harness, (entries) =>
    entries.some(
      (entry) =>
        entry.traceId === trace &&
        entry.event === 'models.audit' &&
        entry.outcome === 'denied' &&
        entry.reason === 'role_forbidden' &&
        entry.userId === actor.userId,
    ),
  )
  assert.ok(
    logs.some(
      (entry) =>
        entry.traceId === trace &&
        entry.event === 'access.decision' &&
        entry.outcome === 'denied' &&
        entry.reason === 'role_forbidden',
    ),
  )
}

test('SH-004 普通成员与只读成员访问管理端点均返回角色拒绝且留审计、不触达中台', async () => {
  const requestsBefore = harness.simulator.requests.length
  const routes: AdminRoute[] = [
    { suffix: '/profiles', method: 'GET' },
    {
      suffix: '/profiles',
      method: 'POST',
      body: createBody('member-created', 'text.generate', configBase),
    },
    { suffix: `/profiles/${ALLOWED}`, method: 'GET' },
    {
      suffix: `/profiles/${ALLOWED}`,
      method: 'PUT',
      body: { config: { ...configBase, modelId: 'vendor-a-async-v3' } },
    },
    { suffix: `/profiles/${ALLOWED}/publish`, method: 'POST', body: { changeSummary: '越权' } },
    { suffix: `/profiles/${ALLOWED}/rollback`, method: 'POST', body: { targetVersion: 1 } },
    { suffix: `/profiles/${ALLOWED}/disable`, method: 'POST', body: {} },
    { suffix: `/profiles/${ALLOWED}/enable`, method: 'POST', body: {} },
    { suffix: `/profiles/${ALLOWED}/authorization`, method: 'POST', body: { state: 'revoked' } },
    { suffix: `/profiles/${ALLOWED}/versions`, method: 'GET' },
    { suffix: '/credentials', method: 'GET' },
  ]
  let index = 0
  for (const actor of [member, viewer]) {
    for (const route of routes) {
      index += 1
      const trace = `trace-sh004-role-${String(index).padStart(2, '0')}`
      await assertRouteRoleDenied(actor, route, trace, requestsBefore)
    }
  }
  assert.equal(index, 22)
  const output = harness.output()
  for (const secret of [member.cookie, viewer.cookie, sessionSecret, privatePem, ns]) {
    assert.ok(!output.includes(secret), `审计日志不得包含敏感值 ${secret.slice(0, 16)}`)
  }
})

test('SH-004 未登录与跨工作台管理请求被拒且不泄露命名空间', async () => {
  const requestsBefore = harness.simulator.requests.length
  const anonymousGet = await harness.request(modelsPath(sc, '/admin/profiles'))
  assert.equal(anonymousGet.status, 401)
  assert.deepEqual(Object.keys(anonymousGet.body as object).sort(), ['code', 'message'])
  assertNoLeak(anonymousGet, [ns])
  const anonymousCreate = await harness.request(modelsPath(sc, '/admin/profiles'), {
    method: 'POST',
    body: createBody('anon-created', 'text.generate', configBase),
  })
  assert.equal(anonymousCreate.status, 401)
  assert.deepEqual(Object.keys(anonymousCreate.body as object).sort(), ['code', 'message'])
  assertNoLeak(anonymousCreate, [ns])

  const wrongWorkbench = await harness.request(
    `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/jm/models/admin/profiles`,
    { cookie: sc.group.account.cookie },
  )
  assert.equal(wrongWorkbench.status, 403)
  assert.deepEqual(wrongWorkbench.body, workbenchForbiddenBody)
  assertNoLeak(wrongWorkbench, [ns])

  const other = await harness.newScenario('cy')
  const crossWorkspace = await harness.request(
    `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/ic/models/admin/profiles`,
    { cookie: other.group.account.cookie },
  )
  assert.equal(crossWorkspace.status, 403)
  assert.deepEqual(crossWorkspace.body, workbenchForbiddenBody)
  assertNoLeak(crossWorkspace, [ns, other.group.namespace])
  const crossDetail = await harness.request(
    `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/ic/models/admin/profiles/${ALLOWED}`,
    { cookie: other.group.account.cookie },
  )
  assert.equal(crossDetail.status, 403)
  assert.deepEqual(crossDetail.body, workbenchForbiddenBody)
  assert.equal(harness.simulator.requests.length, requestsBefore)
})

test('SH-004 普通成员只可选择已发布授权模型，越权修改被拒且不触达中台', async () => {
  const profilesResponse = await harness.api(sc, '/capabilities?purpose=text.generate', {
    cookie: member.cookie,
  })
  const profiles = capabilitiesOf(profilesResponse)
  assert.deepEqual(
    profiles.map((item) => item.profileKey),
    [ALLOWED, REVOKED],
  )
  assert.equal(profiles[0]?.available, true)
  assert.equal(profiles[0]?.authorization.authorized, true)
  assert.equal(profiles[1]?.available, false)
  assert.equal(profiles[1]?.unavailableReason, 'MODEL_AUTHORIZATION_REVOKED')
  assert.equal(profiles[1]?.authorization.authorized, false)
  const allowed = profiles[0]
  const ok = invocationOf(
    await harness.api(sc, '/invocations', {
      cookie: member.cookie,
      method: 'POST',
      body: submitBody('sh004-member-allowed', {
        profileKey: ALLOWED,
        parameters: { prompt: '成员合成请求' },
      }),
    }),
    202,
  )
  assert.equal(ok.profileKey, ALLOWED)
  assert.equal(ok.configVersion, 1)
  assert.equal(ok.status, 'pending')
  assert.equal(allowed?.configVersion, 1)
  const revReq = await harness.api(sc, '/invocations', {
    cookie: member.cookie,
    method: 'POST',
    body: submitBody('sh004-member-revoked', {
      profileKey: REVOKED,
      parameters: { prompt: '未授权模型' },
    }),
  })
  assert.equal(revReq.status, 403, revReq.text)
  assert.deepEqual(revReq.body, {
    code: 'MODEL_AUTHORIZATION_REVOKED',
    message: '模型授权已撤销',
  })
})

test('SH-004 普通成员越权修改配置被拒、不触达中台且配置状态不变', async () => {
  const requestsBefore = harness.simulator.requests.length
  for (const action of ['disable', 'enable']) {
    const denied = await adminApi(
      { cookie: member.cookie, method: 'POST', body: {} },
      `/profiles/${ALLOWED}/${action}`,
    )
    assertRoleDenied(denied, requestsBefore)
  }
  const deniedDraft = await adminApi(
    {
      cookie: member.cookie,
      method: 'PUT',
      body: { config: { ...configBase, modelId: 'vendor-a-async-v9' } },
    },
    `/profiles/${ALLOWED}`,
  )
  assertRoleDenied(deniedDraft, requestsBefore)
  const ownerView = profileOf(await adminApi({}, `/profiles/${ALLOWED}`))
  assert.equal(ownerView.draft.modelId, 'vendor-a-async-v1')
  assert.equal(ownerView.publishedVersion, 1)
  assert.equal(ownerView.enabled, true)
  const ownerRevoked = profileOf(await adminApi({}, `/profiles/${REVOKED}`))
  assert.equal(ownerRevoked.authorization.state, 'revoked')
})
