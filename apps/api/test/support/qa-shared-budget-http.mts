import assert from 'node:assert/strict'
import { createApiClient } from './identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './identity-http-fixtures.mts'
import {
  acceptInvitation,
  createActiveAccount,
  inviteMember,
  type PermissionContext,
} from './permissions-http-flow.mts'
import { flowAdminRequest } from './platform-admin-http.mts'
import type { TaskHarness } from './tasks-http-harness.mts'
import { bodyOf, usageClient } from './usage-http-harness.mts'

const FEE = 'provider_fee_micros'

function ctxOf(h: TaskHarness): PermissionContext {
  return {
    client: createApiClient(h.base),
    authUrl: h.space.runtimeEnv.OPTISENSUS_AUTH_DATABASE_URL!,
    identityUrl: h.space.runtimeEnv.OPTISENSUS_IDENTITY_DATABASE_URL!,
    identity: { ...identityConfig, environment: 'test' },
    probes: [],
    output: () => h.output(),
    adminToken,
    sessionSecret,
    privatePem,
  }
}

export async function budgetTargetAccess(h: TaskHarness) {
  const sc = await h.scenario('ic')
  const ctx = ctxOf(h)
  const account = await createActiveAccount(ctx, 'base-007-budget-target@example.test', 'budget-target')
  const invitationId = await inviteMember(
    ctx,
    sc.group.account.cookie,
    sc.group.workspaceId,
    account.email,
    'member',
  )
  await acceptInvitation(ctx, account.cookie, invitationId)
  const userId = account.userId
  const roles = '/v1/workspaces/' + sc.group.workspaceId + '/roles/'
  const admin = (path: string, body?: unknown) =>
    flowAdminRequest(ctx, roles + path, body ? { method: 'POST', body } : {})
  const plan = bodyOf(await admin('preview'), 200) as { revision: string; openings: { id: string }[] }
  bodyOf(await admin('activate', { revision: plan.revision }), 200)
  const write = (target: string, createOnly = false) =>
    h.usage(sc, 'PUT', '/budgets', {
      userId: target,
      model: 'frame-model-v1',
      unit: FEE,
      limitAmount: createOnly ? 500 : 800,
      ...(createOnly && { createOnly }),
    })
  bodyOf(await write(userId, true), 200)
  bodyOf(await write(sc.group.account.userId, true), 200)
  bodyOf(await write(userId), 200)
  const summary = () => usageClient(h).summary(sc)
  const before = await summary()
  const foreign = (await h.scenario('cy')).group.account.userId
  const denied = bodyOf(await write(foreign, true), 403)
  assert.ok(!JSON.stringify(denied).includes(foreign))
  for (const role of ['viewer', null]) {
    bodyOf(await admin('assign', { userId, workbench: 'ic', entitlementId: plan.openings[0]!.id, role }), 200)
    assert.deepEqual(bodyOf(await write(userId, true), 403), denied)
    assert.deepEqual(bodyOf(await write(userId), 403), denied)
    assert.deepEqual(await summary(), before)
  }
}
