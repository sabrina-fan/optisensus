import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, before, test } from 'node:test'
import {
  PLATFORM_ADMIN_INITIAL_PASSWORD,
  PLATFORM_ADMIN_PASSWORD,
  harnessAdminSession,
  type PlatformAdminSession,
} from './support/platform-admin-http.mts'
import { startModelHarness, type ModelHarness, type ModelScenario } from './support/mp-005-harness.mts'
import {
  ADMIN_PROFILE_KEY,
  PLATFORM_ADMIN_BASE,
  PLATFORM_ADMIN_NAMESPACE,
  assertRecordedAdminRequest,
} from './support/mp-005-admin-http-context.mts'
import { baseAdminConfig, createBody, profileOf, publishBody } from './support/mp-005-admin-test-support.mts'
import { seedCredential } from './support/mp-005-test-support.mts'
import {
  adminToken,
  identityConfig,
  platformAdminIdentityConfig,
  privatePem,
  sessionSecret,
} from './support/identity-http-fixtures.mts'
import {
  assertForbidden,
  createSignedInAccount,
  findAudit,
  signInForTest,
  waitForAudit,
  type LogEntry,
} from './support/platform-admin-test-support.mts'

let harness: ModelHarness
let sc: ModelScenario
let admin: PlatformAdminSession
let owner: ModelScenario['group']['account']
let ns: string
let employeeCookie: string
let duplicateUser: { id: string }
let promotedCookie: string
let modelTrace: string

const resetPath = '/v1/admin/password-reset-requests'
const employeeEmail = `b2-employee-${randomUUID().slice(0, 8)}@example.test`
const employeeInitial = 'initial-Employee-2026!'
const employeePassword = 'changed-Employee-2026!'
const duplicateEmail = `b2-dup-${randomUUID().slice(0, 8)}@example.test`

function assertModelAdminRequest(target: ModelHarness): void {
  assertRecordedAdminRequest(
    {
      harness: target,
      sc,
      ns,
      ownerId: owner.userId,
      admin: admin as never,
      actorId: admin.userId,
      configA: baseAdminConfig(),
      configB: baseAdminConfig(),
    } as never,
    target.simulator.requests.at(-1),
    'POST',
    '/v1/models/profiles',
    modelTrace,
  )
}

function forgedHeaders(): Record<string, string> {
  return {
    'x-actor-id': admin.userId,
    'x-catalog-client-id': 'spoofed-client',
    'x-owner-namespace': PLATFORM_ADMIN_NAMESPACE,
    'x-optisensus-admin-token': adminToken,
  }
}

function platformAuditOf(entries: LogEntry[], predicate: (entry: LogEntry) => boolean): LogEntry | undefined {
  return findAudit(entries, (entry) => entry.event === 'platform.audit' && predicate(entry))
}

before(async () => {
  harness = await startModelHarness()
})

after(async () => {
  await harness?.close()
})

test('B2 平台管理员开户、重复冲突与审计记录真实 actorId', async () => {
  admin = await harnessAdminSession(harness)
  sc = await harness.newScenario('ic')
  ns = sc.group.namespace
  owner = sc.group.account
  seedCredential(harness.simulator, ns, 'vendor-a')
  employeeCookie = await createSignedInAccount(harness, employeeEmail, employeeInitial, employeePassword)

  const createTrace = `trace-b2-create-${randomUUID().slice(0, 8)}`
  const duplicateTrace = `trace-b2-dup-${randomUUID().slice(0, 8)}`
  const duplicateCreated = await harness.request('/v1/admin/users', {
    method: 'POST',
    cookie: admin.cookie,
    headers: { 'x-trace-id': duplicateTrace },
    body: { email: duplicateEmail, name: '合成员工', password: employeeInitial },
  })
  assert.equal(duplicateCreated.status, 201, duplicateCreated.text)
  duplicateUser = (duplicateCreated.body as { user: { id: string } }).user
  const duplicate = await harness.request('/v1/admin/users', {
    method: 'POST',
    cookie: admin.cookie,
    headers: { 'x-trace-id': createTrace },
    body: { email: duplicateEmail, name: '合成员工', password: employeeInitial },
  })
  assert.equal(duplicate.status, 409, duplicate.text)
  assert.ok(!duplicate.text.includes(employeeInitial))

  const userAudits = await waitForAudit(
    harness,
    (entry) =>
      entry.action === 'admin.users.create' && entry.outcome === 'denied' && entry.traceId === createTrace,
  )
  const duplicateAudit = findAudit(
    userAudits,
    (entry) => entry.action === 'admin.users.create' && entry.traceId === createTrace,
  )
  assert.equal(duplicateAudit?.actorId, admin.userId)
  assert.equal(duplicateAudit?.outcome, 'denied')
  assert.ok(
    userAudits.some(
      (entry) =>
        entry.action === 'admin.users.create' &&
        entry.outcome === 'ok' &&
        entry.actorId === admin.userId &&
        entry.resourceId === duplicateUser.id,
    ),
  )
})

test('B2 普通员工、工作台管理员无法越权且伪造标识不泄漏资源', async () => {
  const anonymous = await harness.request(resetPath)
  assert.equal(anonymous.status, 401, anonymous.text)
  const employee = await harness.request(resetPath, { cookie: employeeCookie })
  assertForbidden(employee, 'PLATFORM_ADMIN_FORBIDDEN', [employeeCookie, employeeEmail])
  const ownerDenied = await harness.request(resetPath, { cookie: owner.cookie })
  assertForbidden(ownerDenied, 'PLATFORM_ADMIN_FORBIDDEN', [owner.cookie, owner.email])

  const requestsBefore = harness.simulator.requests.length
  const headers = forgedHeaders()
  const ownerModel = await harness.request(`${PLATFORM_ADMIN_BASE}/profiles`, {
    cookie: owner.cookie,
    headers,
  })
  assertForbidden(ownerModel, 'PLATFORM_ADMIN_FORBIDDEN', [owner.cookie, owner.email, ns])
  const employeeModel = await harness.request(`${PLATFORM_ADMIN_BASE}/profiles`, {
    cookie: employeeCookie,
    headers,
  })
  assertForbidden(employeeModel, 'PLATFORM_ADMIN_FORBIDDEN', [employeeCookie, employeeEmail, ns])
  const anonymousModel = await harness.request(`${PLATFORM_ADMIN_BASE}/profiles`, { headers })
  assert.equal(anonymousModel.status, 401, anonymousModel.text)
  assert.ok(!anonymousModel.text.includes(ns))
  const ownerWorkbench = await harness.api(sc, '/admin/profiles', {
    cookie: owner.cookie,
    headers,
  })
  assertForbidden(ownerWorkbench, 'PLATFORM_ADMIN_FORBIDDEN', [owner.cookie, ns])
  assert.equal(harness.simulator.requests.length, requestsBefore)
})

test('B2 平台管理员共享模型目录创建仍用中台 model.admin JWT', async () => {
  const missingProfile = await harness.request(
    `${PLATFORM_ADMIN_BASE}/profiles/does-not-exist-${randomUUID().slice(0, 6)}`,
    { cookie: admin.cookie, headers: { 'x-trace-id': `trace-b2-missing-${randomUUID().slice(0, 8)}` } },
  )
  assert.equal(missingProfile.status, 404, missingProfile.text)
  modelTrace = `trace-b2-model-${randomUUID().slice(0, 8)}`
  const created = await harness.request(`${PLATFORM_ADMIN_BASE}/profiles`, {
    method: 'POST',
    cookie: admin.cookie,
    headers: { 'x-trace-id': modelTrace },
    body: createBody(ADMIN_PROFILE_KEY, 'text.generate', {
      ...baseAdminConfig(),
      modelId: 'vendor-a-async-v1',
    }),
  })
  profileOf(created, 201)
  assertModelAdminRequest(harness)
  assert.deepEqual(harness.simulator.requests.at(-1)?.claims, {
    clientId: platformAdminIdentityConfig.clientId,
    environment: 'test',
    tenantId: identityConfig.tenantId,
    ownerNamespace: PLATFORM_ADMIN_NAMESPACE,
    actorId: admin.userId,
    scope: 'model.admin',
    catalogClientId: identityConfig.clientId,
  })
})

test('B2 模型目录重复创建、发布与失败请求均有审计', async () => {
  const duplicateProfile = await harness.request(`${PLATFORM_ADMIN_BASE}/profiles`, {
    method: 'POST',
    cookie: admin.cookie,
    headers: { 'x-trace-id': `trace-b2-model-dup-${randomUUID().slice(0, 8)}` },
    body: createBody(ADMIN_PROFILE_KEY, 'text.generate', {
      ...baseAdminConfig(),
      modelId: 'vendor-a-async-v1',
    }),
  })
  assert.equal(duplicateProfile.status, 409, duplicateProfile.text)
  const published = await harness.request(`${PLATFORM_ADMIN_BASE}/profiles/${ADMIN_PROFILE_KEY}/publish`, {
    method: 'POST',
    cookie: admin.cookie,
    body: publishBody('B2 首次发布'),
  })
  assert.equal(published.status, 201, published.text)

  const audits = await waitForAudit(
    harness,
    (entry) =>
      entry.action === 'models.profiles.create' &&
      entry.outcome === 'ok' &&
      entry.actorId === admin.userId &&
      entry.traceId === modelTrace,
  )
  const createOk = platformAuditOf(
    audits,
    (entry) =>
      entry.action === 'models.profiles.create' && entry.outcome === 'ok' && entry.traceId === modelTrace,
  )
  assert.equal(createOk?.actorType, 'platform_admin')
  assert.equal(createOk?.resourceType, 'model_profile')
  assert.equal(createOk?.resourceId, ADMIN_PROFILE_KEY)
  const createDup = findAudit(
    audits,
    (entry) =>
      entry.action === 'models.profiles.create' && entry.outcome !== 'ok' && entry.actorId === admin.userId,
  )
  assert.ok(createDup, '重复创建应有失败审计')
  assert.equal(createDup?.code, 'MODEL_PROFILE_EXISTS')
  const missing = findAudit(
    audits,
    (entry) => entry.action === 'models.profiles.read' && entry.outcome === 'denied',
  )
  assert.equal(missing?.actorId, admin.userId)
})

test('B2 平台管理员授予实时生效、幂等并保护最后一名管理员', async () => {
  const lastAdmin = await harness.request(`/v1/admin/platform-admins/${admin.userId}`, {
    method: 'DELETE',
    cookie: admin.cookie,
  })
  assert.equal(lastAdmin.status, 409, lastAdmin.text)
  assert.equal((lastAdmin.body as { code: string }).code, 'LAST_PLATFORM_ADMIN')

  const grant = await harness.request('/v1/admin/platform-admins', {
    method: 'POST',
    cookie: admin.cookie,
    body: { email: employeeEmail },
  })
  assert.equal(grant.status, 200, grant.text)
  assert.equal((grant.body as { changed: boolean }).changed, true)
  const staleAfterGrant = await harness.request(resetPath, { cookie: employeeCookie })
  assert.equal(staleAfterGrant.status, 401, staleAfterGrant.text)
  const promotedSignIn = await signInForTest(harness, employeeEmail, employeePassword)
  assert.equal(promotedSignIn.status, 200)
  promotedCookie = promotedSignIn.cookie
  const promoted = await harness.request(resetPath, { cookie: promotedCookie })
  assert.equal(promoted.status, 200, promoted.text)
  const grantAgain = await harness.request('/v1/admin/platform-admins', {
    method: 'POST',
    cookie: admin.cookie,
    body: { email: employeeEmail },
  })
  assert.equal(grantAgain.status, 200, grantAgain.text)
  assert.equal((grantAgain.body as { changed: boolean }).changed, false)

  const grantAudits = await waitForAudit(
    harness,
    (entry) =>
      entry.action === 'admin.platform_admin.grant' &&
      entry.outcome === 'ok' &&
      entry.changed === false &&
      entry.actorId === admin.userId,
  )
  assert.ok(
    platformAuditOf(
      grantAudits,
      (entry) => entry.action === 'admin.platform_admin.grant' && entry.changed === false,
    ),
  )
  assert.ok(
    platformAuditOf(
      grantAudits,
      (entry) =>
        entry.action === 'admin.platform_admin.revoke' &&
        entry.code === 'LAST_PLATFORM_ADMIN' &&
        entry.actorId === admin.userId,
    ),
  )
})

test('B2 平台管理员撤销实时失效、幂等并写入审计', async () => {
  const grant = await harness.request('/v1/admin/platform-admins', {
    method: 'POST',
    cookie: admin.cookie,
    body: { email: employeeEmail },
  })
  const promotedId = (grant.body as { user: { id: string } }).user.id
  const revoked = await harness.request(`/v1/admin/platform-admins/${promotedId}`, {
    method: 'DELETE',
    cookie: admin.cookie,
  })
  assert.equal(revoked.status, 200, revoked.text)
  assert.equal((revoked.body as { changed: boolean }).changed, true)
  const afterRevoke = await harness.request(resetPath, { cookie: promotedCookie })
  assert.equal(afterRevoke.status, 401, afterRevoke.text)
  const revokeAgain = await harness.request(`/v1/admin/platform-admins/${promotedId}`, {
    method: 'DELETE',
    cookie: admin.cookie,
  })
  assert.equal(revokeAgain.status, 200, revokeAgain.text)
  assert.equal((revokeAgain.body as { changed: boolean }).changed, false)

  const revokeAudits = await waitForAudit(
    harness,
    (entry) =>
      entry.action === 'admin.platform_admin.revoke' &&
      entry.outcome === 'ok' &&
      entry.changed === true &&
      entry.actorId === admin.userId,
  )
  assert.ok(
    platformAuditOf(
      revokeAudits,
      (entry) =>
        entry.action === 'admin.platform_admin.revoke' &&
        entry.outcome === 'ok' &&
        entry.actorId === admin.userId &&
        entry.changed === true,
    ),
  )
})

test('B2 管理日志不泄露密码、会话、密钥或 JWT', async () => {
  const output = harness.output()
  for (const secret of [
    adminToken,
    PLATFORM_ADMIN_INITIAL_PASSWORD,
    PLATFORM_ADMIN_PASSWORD,
    employeeInitial,
    employeePassword,
    employeeCookie,
    owner.cookie,
    admin.cookie,
    sessionSecret,
    privatePem,
    ns,
  ]) {
    assert.ok(!output.includes(secret), `日志不得包含敏感值 ${secret.slice(0, 16)}`)
  }
  assert.ok(!/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/u.test(output), '日志不得包含 JWT')
})
