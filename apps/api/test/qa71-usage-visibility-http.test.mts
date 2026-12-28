import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createApiClient } from './support/identity-http-client.mts'
import { adminToken, identityConfig, privatePem, sessionSecret } from './support/identity-http-fixtures.mts'
import {
  acceptInvitation,
  createActiveAccount,
  grantEntitlement,
  openingIdFor,
  inviteMember,
  type PermissionContext,
} from './support/permissions-http-flow.mts'
import {
  jpegBody,
  startTaskHarness,
  taskOf,
  type TaskHarness,
  type TaskScenario,
} from './support/tasks-http-harness.mts'
import { usageClient } from './support/usage-http-harness.mts'

function context(h: TaskHarness): PermissionContext {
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

async function join(ctx: PermissionContext, sc: TaskScenario, role: 'member' | 'viewer' | 'admin') {
  const account = await createActiveAccount(ctx, 'usage-' + role + '@example.test', role)
  const { workspaceId, account: owner } = sc.group
  const invitation = await inviteMember(ctx, owner.cookie, workspaceId, account.email, role)
  await acceptInvitation(ctx, account.cookie, invitation)
  return { ...sc, group: { ...sc.group, account } }
}

async function createPair(h: TaskHarness, sc: TaskScenario, author: TaskScenario) {
  const usage = usageClient(h)
  const model = 'qa71-frame'
  const userId = author.group.account.userId
  await usage.putBudget(sc, { userId, model, unit: 'compute_ms', limitAmount: 9000 })
  const body = {
    entitlementId: openingIdFor(sc.group.namespace),
    taskKind: 'clip_frame',
    model,
    terms: [{ unit: 'compute_ms', estimateAmount: 400, multiplierNumerator: 1, multiplierDenominator: 1 }],
  }
  assert.equal((await h.usage(sc, 'POST', '/pricing-rules', body)).status, 201)
  const first = taskOf(await h.createTask(author, jpegBody('qa71-shared')), 201)
  taskOf(await h.createTask(author, jpegBody('qa71-other')), 201)
  return first.id
}

test('SH-004 同台可读任务保留任务明细，账户及总额仅本人和管理员可见', async (t) => {
  const h = await startTaskHarness()
  t.after(() => h.close())
  const ctx = context(h)
  const sc = await h.scenario('ic')
  const author = await join(ctx, sc, 'member')
  const admin = await join(ctx, sc, 'admin')
  const id = await createPair(h, sc, author)
  await grantEntitlement(ctx, sc.group.account.cookie, sc.group.workspaceId, 'cy')
  const viewer = await join(ctx, sc, 'viewer')
  const query = '?taskId=' + id
  const usage = usageClient(h)
  const own = await usage.summary(author, query)
  assert.equal(own.totals.reservedAmount, 800)
  assert.equal(own.totals.availableAmount, 8200)
  assert.equal(own.reservations.length, 1)
  assert.equal(own.ledgerEntries.length, 1)
  assert.deepEqual(await usage.summary(admin, query), own)
  assert.deepEqual(await usage.summary(sc, query), own)
  const outsider = await h.scenario('jm')
  const foreign = { ...sc, group: { ...sc.group, account: outsider.group.account } }
  assert.equal((await h.usage(foreign, 'GET', '/summary' + query)).status, 403)
  const cy = { ...viewer, group: { ...viewer.group, workbench: 'cy' as const } }
  assert.deepEqual((await usage.summary(cy, query)).counts, {
    accounts: 0,
    reservations: 0,
    ledgerEntries: 0,
  })
  assert.equal((await h.getTask(viewer, id)).status, 200)
  const shared = await usage.summary(viewer, query)
  assert.deepEqual(shared.reservations, own.reservations)
  assert.deepEqual(shared.ledgerEntries, own.ledgerEntries)
  t.diagnostic(
    JSON.stringify({
      accounts: shared.accounts.length,
      totals: shared.totals,
      taskReserved: shared.reservations[0]?.estimatedAmount,
    }),
  )
  assert.equal(shared.accounts.length, 0)
  assert.equal(shared.counts.accounts, 0)
  assert.deepEqual(shared.totals, {
    limitAmount: 0,
    reservedAmount: 0,
    settledAmount: 0,
    reversedAmount: 0,
    availableAmount: 0,
  })
})
