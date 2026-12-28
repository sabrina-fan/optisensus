import { queuedWrite, reversalState } from '../../../../infrastructure/database/support/usage-admin-lock.mts'
import { bodyOf, usageClient } from './usage-http-harness.mts'
import assert from 'node:assert/strict'
import { adminToken } from './identity-http-fixtures.mts'
import { createApiClient } from './identity-http-client.mts'
import { flowAdminRequest } from './platform-admin-http.mts'
import { openingIdFor } from './permissions-http-flow.mts'
import type { TaskHarness, TaskScenario } from './tasks-http-harness.mts'

function usageRoles(h: TaskHarness, sc: TaskScenario) {
  const {
    workspaceId,
    workbench,
    namespace,
    account: { userId },
  } = sc.group
  const original = openingIdFor(namespace)
  const ctx = {
    client: createApiClient(h.base),
    authUrl: h.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    adminToken,
  }
  async function admin(path: string, fields: Record<string, unknown>) {
    const r = await flowAdminRequest(ctx, '/v1/workspaces/' + workspaceId + '/roles/' + path, {
      method: 'POST',
      body: { workbench, ...fields },
    })
    assert.equal(r.status, 200, r.text)
    return r.body as { entitlementId: string }
  }
  const assign = (role: 'member' | 'admin', entitlementId = original) =>
    admin('assign', { userId, role, entitlementId })
  async function reopen() {
    await admin('opening', { entitlementId: original })
    const { entitlementId } = await admin('opening', { entitlementId: null })
    assert.notEqual(entitlementId, original)
    await assign('admin', entitlementId)
    return entitlementId
  }
  return { original, assign, reopen }
}

export async function checkPricingAccess(h: TaskHarness) {
  const sc = await h.scenario('cy')
  const { workspaceId, namespace: ownerNamespace, workbench } = sc.group
  const { original, assign, reopen } = usageRoles(h, sc)
  const taskKind = 'qa_queued_price'
  const operation = 'media.frame'
  const pricing = 'pricing:' + JSON.stringify({ workspaceId, ownerNamespace, workbench, taskKind, operation })
  const publish = (entitlementId?: string) =>
    h.usage(sc, 'POST', '/pricing-rules', {
      entitlementId,
      model: 'frame-model-v1',
      taskKind,
      operation,
      terms: [{ unit: 'compute_ms', estimateAmount: 50, multiplierNumerator: 1, multiplierDenominator: 1 }],
    })
  const foreign = await h.scenario('ic')
  bodyOf(await publish(), 403)
  bodyOf(await publish(openingIdFor(foreign.group.namespace)), 403)
  const write = () => publish(original)
  const denied = await queuedWrite(h.adminUrl, { pricing }, write, async () => {
    await assign('member')
    bodyOf(await write(), 403)
  })
  bodyOf(denied, 403)
  await assign('admin')
  assert.partialDeepStrictEqual(bodyOf(await write(), 201), { rule: { version: 1 } })
  let fresh: string | undefined
  bodyOf(
    await queuedWrite(h.adminUrl, { pricing }, write, async () => {
      fresh = await reopen()
    }),
    403,
  )
  assert.ok(fresh)
  bodyOf(await write(), 403)
  assert.partialDeepStrictEqual(bodyOf(await publish(fresh), 201), { rule: { version: 1 } })
}

export async function checkReversalAccess(h: TaskHarness, sc: TaskScenario, reservation: string) {
  const u = usageClient(h)
  const { original, assign, reopen } = usageRoles(h, sc)
  const reverse = (entitlementId?: string) =>
    h.usage(sc, 'POST', '/reversals', {
      entitlementId,
      reservationId: reservation,
      amount: 1,
      reason: 'qa',
      idempotencyKey: 'qa-race',
    })
  const before = await u.summary(sc)
  const originalState = await reversalState(h.adminUrl, reservation)
  assert.equal(originalState.length, 1)
  bodyOf(await reverse(), 403)
  bodyOf(await reverse(openingIdFor((await h.scenario('cy')).group.namespace)), 403)
  const write = () => reverse(original)
  bodyOf(await queuedWrite(h.adminUrl, { reservation }, write, () => assign('member')), 403)
  await assign('admin')
  assert.deepEqual(await u.summary(sc), before)
  bodyOf(await queuedWrite(h.adminUrl, { reservation }, write, reopen), 403)
  bodyOf(await write(), 403)
  assert.deepEqual((await u.summary(sc)).ledgerEntries, [])
  assert.deepEqual(await reversalState(h.adminUrl, reservation), originalState)
}
