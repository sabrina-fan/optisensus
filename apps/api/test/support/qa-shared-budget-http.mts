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
import type { TaskHarness, TaskScenario } from './tasks-http-harness.mts'
import { bodyOf, usageClient } from './usage-http-harness.mts'

const FEE = 'provider_fee_micros'
type Opening = { id: string; workbench: string }
type Plan = { revision: string; openings: Opening[] }
type RoleAdmin = ReturnType<typeof roleAdmin>
type BudgetPut = (
  target: string,
  model: string,
  fields: Readonly<Record<string, unknown>>,
  entitlementId: string | null,
) => ReturnType<TaskHarness['usage']>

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

function roleAdmin(ctx: PermissionContext, workspaceId: string) {
  const base = '/v1/workspaces/' + workspaceId + '/roles/'
  return (path: string, body?: unknown) =>
    flowAdminRequest(ctx, base + path, body ? { method: 'POST', body } : {})
}

function openingOf(plan: Plan, workbench: string) {
  const opening = plan.openings.find((row) => row.workbench === workbench)
  assert.ok(opening)
  return opening
}

function budgetPut(h: TaskHarness, sc: TaskScenario): BudgetPut {
  return (target, model, fields, entitlementId) =>
    h.usage(sc, 'PUT', '/budgets', {
      userId: target,
      model,
      unit: FEE,
      ...fields,
      ...(entitlementId === null ? {} : { entitlementId }),
    })
}

async function prepareRoles(h: TaskHarness) {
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
  const admin = roleAdmin(ctx, sc.group.workspaceId)
  const plan = bodyOf(await admin('preview'), 200) as Plan
  bodyOf(await admin('activate', { revision: plan.revision }), 200)
  return { sc, account, admin, plan }
}

type RoleDenial = {
  h: TaskHarness
  sc: TaskScenario
  userId: string
  admin: RoleAdmin
  opening: Opening
  denied: Record<string, unknown>
}

async function verifyRoleDenials({ h, sc, userId, admin, opening, denied }: RoleDenial) {
  const put = budgetPut(h, sc)
  const summary = () => usageClient(h).summary(sc)
  const before = await summary()
  for (const role of ['viewer', null]) {
    bodyOf(await admin('assign', { userId, workbench: 'ic', entitlementId: opening.id, role }), 200)
    assert.deepEqual(
      bodyOf(await put(userId, 'frame-model-v1', { limitAmount: 501, createOnly: true }, opening.id), 403),
      denied,
    )
    assert.deepEqual(
      bodyOf(await put(userId, 'frame-model-v1', { limitAmount: 801 }, opening.id), 403),
      denied,
    )
    assert.deepEqual(await summary(), before)
  }
}

export async function budgetTargetAccess(h: TaskHarness) {
  const { sc, account, admin, plan } = await prepareRoles(h)
  const opening = openingOf(plan, 'ic')
  const put = budgetPut(h, sc)
  for (const [target, createOnly] of [
    [account.userId, true],
    [sc.group.account.userId, true],
    [account.userId, false],
  ] as const)
    bodyOf(
      await put(
        target,
        'frame-model-v1',
        { limitAmount: createOnly ? 500 : 800, ...(createOnly && { createOnly }) },
        opening.id,
      ),
      200,
    )
  const summary = () => usageClient(h).summary(sc)
  const before = await summary()
  const foreign = (await h.scenario('cy')).group.account.userId
  const denied = bodyOf(
    await put(foreign, 'frame-model-v1', { limitAmount: 500, createOnly: true }, opening.id),
    403,
  )
  assert.ok(!JSON.stringify(denied).includes(foreign))
  assert.deepEqual(
    bodyOf(await put(account.userId, 'frame-model-v1', { limitAmount: 810 }, null), 403),
    denied,
  )
  assert.deepEqual(
    bodyOf(await put(account.userId, 'unbound-model', { limitAmount: 120, createOnly: true }, null), 403),
    denied,
  )
  assert.deepEqual(await summary(), before)
  await verifyRoleDenials({ h, sc, userId: account.userId, admin, opening, denied })
  await bindingCases(h, sc, account.userId, admin, opening)
}

async function bindingRows(h: TaskHarness, sc: TaskScenario, userId: string) {
  const summary = await usageClient(h).summary(sc)
  return summary.accounts.filter((row) => row.userId === userId && row.model === 'binding-model')
}

async function bindingSetup(
  h: TaskHarness,
  sc: TaskScenario,
  userId: string,
  admin: RoleAdmin,
  old: Opening,
) {
  bodyOf(await admin('assign', { userId, workbench: 'ic', entitlementId: old.id, role: 'member' }), 200)
  const put = budgetPut(h, sc)
  const current = bodyOf(
    await put(userId, 'binding-model', { limitAmount: 100, createOnly: true }, old.id),
    200,
  ).account
  bodyOf(await put(userId, 'binding-model', { limitAmount: 150 }, old.id), 200)
  const before = await usageClient(h).summary(sc)
  assert.equal((await put(userId, 'binding-model', { limitAmount: 120 }, null)).status, 403)
  assert.equal((await put(userId, 'legacy-create', { limitAmount: 120, createOnly: true }, null)).status, 403)
  assert.deepEqual(await usageClient(h).summary(sc), before)
  return { put, current: current as { id: string; ownerNamespace: string } }
}

async function reopenOpening(admin: RoleAdmin, old: Opening) {
  bodyOf(await admin('opening', { workbench: 'ic', entitlementId: old.id }), 200)
  const fresh = bodyOf(await admin('opening', { workbench: 'ic', entitlementId: null }), 200) as {
    entitlementId: string
  }
  assert.notEqual(fresh.entitlementId, old.id)
  return fresh.entitlementId
}

type RejectedBinding = {
  h: TaskHarness
  sc: TaskScenario
  put: BudgetPut
  userId: string
  entitlementId: string | null
  fields: Readonly<Record<string, unknown>>
}

async function assertRejectedBinding({ h, sc, put, userId, entitlementId, fields }: RejectedBinding) {
  const before = await bindingRows(h, sc, userId)
  assert.equal((await put(userId, 'binding-model', fields, entitlementId)).status, 403)
  assert.deepEqual(await bindingRows(h, sc, userId), before)
}

async function bindingCases(
  h: TaskHarness,
  sc: TaskScenario,
  userId: string,
  admin: RoleAdmin,
  old: Opening,
) {
  const { put, current } = await bindingSetup(h, sc, userId, admin, old)
  const fresh = await reopenOpening(admin, old)
  for (const [actor, role] of [
    [sc.group.account.userId, 'admin'],
    [userId, 'member'],
  ] as const)
    bodyOf(await admin('assign', { userId: actor, workbench: 'ic', entitlementId: fresh, role }), 200)
  const reject = (entitlementId: string | null, fields: Readonly<Record<string, unknown>>) =>
    assertRejectedBinding({ h, sc, put, userId, entitlementId, fields })
  await reject(null, { limitAmount: 200, createOnly: true })
  await reject(old.id, { limitAmount: 200, createOnly: true })
  await reject(null, { limitAmount: 200 })
  await reject(old.id, { limitAmount: 200 })
  const freshOpen = bodyOf(
    await put(userId, 'binding-model', { limitAmount: 300, createOnly: true }, fresh),
    200,
  ).account as { id: string; ownerNamespace: string }
  assert.notEqual(freshOpen.ownerNamespace, current.ownerNamespace)
  assert.equal(
    (await put(userId, 'binding-model', { limitAmount: 301, createOnly: true }, fresh)).status,
    409,
  )
  const twenty = bodyOf(await put(userId, 'binding-model', { limitAmount: 20 }, fresh), 200).account as {
    id: string
  }
  assert.equal(twenty.id, freshOpen.id)
  const stable = await bindingRows(h, sc, userId)
  assert.deepEqual(
    stable.map((row) => [row.model, row.limitAmount]),
    [['binding-model', 20]],
  )
  await reject(null, { limitAmount: 8 })
  await reject(old.id, { limitAmount: 8 })
  assert.deepEqual(await bindingRows(h, sc, userId), stable)
}
