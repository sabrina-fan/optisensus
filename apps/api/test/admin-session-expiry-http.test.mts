import assert from 'node:assert/strict'
import { test } from 'node:test'
import { harnessAdminSession } from './support/platform-admin-http.mts'
import { startModelHarness } from './support/mp-005-harness.mts'
import { PLATFORM_ADMIN_BASE } from './support/mp-005-admin-http-context.mts'
import { findAudit, waitForAudit } from './support/platform-admin-test-support.mts'

test('B2 过期平台管理员会话返回 401 并记录真实 actor 审计', async () => {
  const expiring = await startModelHarness({
    extraEnv: { OPTISENSUS_ADMIN_SESSION_TTL_SECONDS: '1' },
  })
  try {
    const session = await harnessAdminSession(expiring)
    const active = await expiring.request('/v1/admin/password-reset-requests', {
      cookie: session.cookie,
    })
    assert.equal(active.status, 200, active.text)
    await new Promise((resolve) => setTimeout(resolve, 1_200))
    const expired = await expiring.request('/v1/admin/password-reset-requests', {
      cookie: session.cookie,
      headers: { 'x-trace-id': 'trace-b2-expired-01' },
    })
    assert.equal(expired.status, 401, expired.text)
    assert.equal((expired.body as { code: string }).code, 'ADMIN_SESSION_EXPIRED')
    const expiredModel = await expiring.request(`${PLATFORM_ADMIN_BASE}/profiles`, {
      cookie: session.cookie,
    })
    assert.equal(expiredModel.status, 401, expiredModel.text)
    assert.equal((expiredModel.body as { code: string }).code, 'ADMIN_SESSION_EXPIRED')
    assert.equal(expiring.simulator.requests.length, 0)
    const logs = await waitForAudit(
      expiring,
      (entry) =>
        entry.action === 'admin.password_reset.list' &&
        entry.code === 'ADMIN_SESSION_EXPIRED' &&
        entry.actorId === session.userId,
    )
    const audit = findAudit(
      logs,
      (entry) =>
        entry.event === 'platform.audit' &&
        entry.action === 'admin.password_reset.list' &&
        entry.code === 'ADMIN_SESSION_EXPIRED' &&
        entry.actorId === session.userId,
    )
    assert.equal(audit?.outcome, 'denied')
    assert.equal(audit?.actorType, 'session')
    assert.ok(
      logs.some(
        (entry) =>
          entry.action === 'models.profiles.list' &&
          entry.code === 'ADMIN_SESSION_EXPIRED' &&
          entry.actorId === session.userId,
      ),
    )
  } finally {
    await expiring.close()
  }
})
