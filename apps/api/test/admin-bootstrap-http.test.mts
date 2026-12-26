import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import {
  BOOTSTRAP_TOKEN_HEADER,
  PLATFORM_ADMIN_EMAIL,
  PLATFORM_ADMIN_NAME,
  PLATFORM_ADMIN_INITIAL_PASSWORD,
  PLATFORM_ADMIN_PASSWORD,
  harnessAdminSession,
} from './support/platform-admin-http.mts'
import { startModelHarness, type ModelHarness } from './support/mp-005-harness.mts'
import { PLATFORM_ADMIN_BASE } from './support/mp-005-admin-http-context.mts'
import {
  assertForbidden,
  findAudit,
  signInForTest,
  waitForAudit,
} from './support/platform-admin-test-support.mts'
import { adminToken } from './support/identity-http-fixtures.mts'

let harness: ModelHarness
let userId: string

before(async () => {
  harness = await startModelHarness()
})

after(async () => {
  await harness?.close()
})

test('B2 bootstrap 开关关闭时拒绝静态凭据', async () => {
  harness.setEnv({ OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'false' })
  await harness.restart()
  const disabled = await harness.request('/v1/admin/bootstrap', {
    method: 'POST',
    headers: { [BOOTSTRAP_TOKEN_HEADER]: adminToken },
    body: { email: PLATFORM_ADMIN_EMAIL, name: PLATFORM_ADMIN_NAME, password: PLATFORM_ADMIN_PASSWORD },
  })
  assert.equal(disabled.status, 403, disabled.text)
  assert.equal((disabled.body as { code: string }).code, 'ADMIN_BOOTSTRAP_DISABLED')

  const bearer = await harness.request('/v1/admin/password-reset-requests', {
    headers: { authorization: `Bearer ${adminToken}` },
  })
  assert.equal(bearer.status, 401, bearer.text)
  const legacyHeader = await harness.request(`${PLATFORM_ADMIN_BASE}/profiles`, {
    headers: { 'x-optisensus-admin-token': adminToken, 'x-admin-token': adminToken },
  })
  assert.equal(legacyHeader.status, 401, legacyHeader.text)
  assert.equal(harness.simulator.requests.length, 0)
})

test('B2 bootstrap 开启时校验一次性 token 并要求首次改密', async () => {
  harness.setEnv({ OPTISENSUS_ADMIN_BOOTSTRAP_ENABLED: 'true' })
  await harness.restart()
  const wrong = await harness.request('/v1/admin/bootstrap', {
    method: 'POST',
    headers: { [BOOTSTRAP_TOKEN_HEADER]: `${adminToken}-wrong` },
    body: { email: PLATFORM_ADMIN_EMAIL, name: PLATFORM_ADMIN_NAME, password: PLATFORM_ADMIN_PASSWORD },
  })
  assert.equal(wrong.status, 401, wrong.text)
  assert.equal((wrong.body as { code: string }).code, 'ADMIN_BOOTSTRAP_UNAUTHORIZED')

  const created = await harness.request('/v1/admin/bootstrap', {
    method: 'POST',
    headers: { [BOOTSTRAP_TOKEN_HEADER]: adminToken },
    body: {
      email: PLATFORM_ADMIN_EMAIL,
      name: PLATFORM_ADMIN_NAME,
      password: PLATFORM_ADMIN_INITIAL_PASSWORD,
    },
  })
  assert.equal(created.status, 201, created.text)
  const user = (created.body as { user: { id: string; role: string } }).user
  userId = user.id
  assert.equal(user.role, 'platform_admin')

  const initial = await signInForTest(harness, PLATFORM_ADMIN_EMAIL, PLATFORM_ADMIN_INITIAL_PASSWORD)
  assert.equal(initial.status, 200)
  assert.equal(initial.mustChangePassword, true)
  const blocked = await harness.request('/v1/admin/password-reset-requests', {
    cookie: initial.cookie,
  })
  assertForbidden(blocked, 'PASSWORD_CHANGE_REQUIRED', [PLATFORM_ADMIN_INITIAL_PASSWORD])
  const changed = await harness.request('/api/auth/change-password', {
    method: 'POST',
    cookie: initial.cookie,
    body: {
      currentPassword: PLATFORM_ADMIN_INITIAL_PASSWORD,
      newPassword: PLATFORM_ADMIN_PASSWORD,
    },
  })
  assert.equal(changed.status, 200, changed.text)
})

test('B2 重复 bootstrap 冲突且成功与拒绝均有可追溯审计', async () => {
  const again = await harness.request('/v1/admin/bootstrap', {
    method: 'POST',
    headers: { [BOOTSTRAP_TOKEN_HEADER]: adminToken },
    body: {
      email: PLATFORM_ADMIN_EMAIL,
      name: PLATFORM_ADMIN_NAME,
      password: PLATFORM_ADMIN_INITIAL_PASSWORD,
    },
  })
  assert.equal(again.status, 409, again.text)
  assert.equal((again.body as { code: string }).code, 'PLATFORM_ADMIN_EXISTS')

  const admin = await harnessAdminSession(harness)
  assert.equal(admin.userId, userId)
  const ok = await harness.request('/v1/admin/password-reset-requests', { cookie: admin.cookie })
  assert.equal(ok.status, 200, ok.text)

  const audits = await waitForAudit(
    harness,
    (entry) =>
      entry.action === 'admin.platform_admin.bootstrap' &&
      entry.outcome === 'ok' &&
      entry.resourceId === userId,
  )
  const success = findAudit(
    audits,
    (entry) =>
      entry.action === 'admin.platform_admin.bootstrap' &&
      entry.outcome === 'ok' &&
      entry.resourceId === userId,
  )
  assert.equal(success?.actorType, 'bootstrap')
  assert.equal(success?.resourceType, 'user')
  assert.equal(typeof success?.traceId, 'string')
  assert.equal(typeof success?.durationMs, 'number')
  const forbidden = findAudit(
    audits,
    (entry) => entry.code === 'PASSWORD_CHANGE_REQUIRED' && entry.actorId === userId,
  )
  assert.equal(forbidden?.outcome, 'denied')
  assert.equal(forbidden?.actorType, 'session')
})
