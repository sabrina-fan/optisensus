import assert from 'node:assert/strict'
import { createApiClient, type ApiResponse } from './identity-http-client.mts'
import { assertRoleForbidden, openingIdFor } from './permissions-http-flow.mts'
import { jpegBody, taskOf, type TaskHarness, type TaskScenario } from './tasks-http-harness.mts'
import { bodyOf, usageClient } from './usage-http-harness.mts'

const FEE = 'provider_fee_micros'
const DURATION = 'compute_ms'

type UsageAs = (
  cookie: string,
  sc: TaskScenario,
  method: 'GET' | 'PUT' | 'POST',
  suffix: string,
  body?: unknown,
) => Promise<ApiResponse>

type AddMember = (
  sc: TaskScenario,
  label: string,
  role: 'member' | 'viewer',
) => Promise<{ userId: string; cookie: string }>

async function createPermissionReview(h: TaskHarness, sc: TaskScenario): Promise<string> {
  const u = usageClient(h)
  await u.configure(sc, {
    model: 'frame-model-review-permissions',
    taskKind: 'review_permissions_frame',
    limits: { fee: 5000, duration: 5000 },
    terms: { feeEstimate: 300, durationEstimate: 1000 },
  })
  const created = taskOf(
    await h.createTask(sc, jpegBody('usage-review-permissions-1', { taskKind: 'review_permissions_frame' })),
    201,
  )
  const accepted = taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  h.simulator.setUsageTotals(accepted.executionId!, [
    { unit: FEE, measured: null, estimated: 360, unknownCount: 1 },
    { unit: DURATION, measured: null, estimated: 1200, unknownCount: 1 },
  ])
  h.simulator.complete(accepted.executionId!)
  taskOf(await h.postAction(sc, created.id, 'reconcile'), 200)
  const queue = bodyOf(
    await h.usage(sc, 'GET', `/reviews?projectId=${sc.project.id}&taskId=${created.id}`),
    200,
  )
  return (queue.reviews as { reviewId: string }[])[0]!.reviewId
}

async function assertRoleDenied(
  usageAs: UsageAs,
  sc: TaskScenario,
  reviewId: string,
  identity: { userId: string; cookie: string },
): Promise<void> {
  assertRoleForbidden(await usageAs(identity.cookie, sc, 'GET', `/reviews?userId=${sc.group.account.userId}`))
  assertRoleForbidden(
    await usageAs(identity.cookie, sc, 'POST', `/reviews/${reviewId}/actions`, {
      entitlementId: openingIdFor(sc.group.namespace),
      projectId: sc.project.id,
      expectedVersion: 1,
      action: 'release',
      reason: 'member_release_forbidden',
      basis: 'permissions_test',
      idempotencyKey: `forbidden-${identity.userId}`,
    }),
  )
  const own = bodyOf(await usageAs(identity.cookie, sc, 'GET', '/reviews'), 200)
  assert.equal((own.reviews as unknown[]).length, 0)
  const hidden = await usageAs(identity.cookie, sc, 'GET', `/reviews/${reviewId}?projectId=${sc.project.id}`)
  assert.equal(hidden.status, 404)
  assert.equal((hidden.body as { code: string }).code, 'BUDGET_REVIEW_NOT_FOUND')
}

async function assertCrossScopeDenied(
  h: TaskHarness,
  usageAs: UsageAs,
  sc: TaskScenario,
  other: TaskScenario,
  reviewId: string,
): Promise<void> {
  const crossProject = await h.usage(sc, 'POST', `/reviews/${reviewId}/actions`, {
    entitlementId: openingIdFor(sc.group.namespace),
    projectId: other.project.id,
    expectedVersion: 1,
    action: 'release',
    reason: 'cross_project_release',
    basis: 'permissions_test',
    idempotencyKey: 'cross-project-review-release',
  })
  assert.equal(crossProject.status, 403)
  assert.equal((crossProject.body as { code: string }).code, 'PROJECT_FORBIDDEN')

  const crossWorkspace = await usageAs(
    sc.group.account.cookie,
    other,
    'GET',
    `/reviews/${reviewId}?projectId=${sc.project.id}`,
  )
  assert.equal(crossWorkspace.status, 403)
  assert.equal((crossWorkspace.body as { code: string }).code, 'WORKBENCH_FORBIDDEN')
}

async function assertSessionDenied(
  h: TaskHarness,
  usageAs: UsageAs,
  addMember: AddMember,
  sc: TaskScenario,
): Promise<void> {
  const missingSession = await usageAs('', sc, 'GET', '/reviews')
  assert.equal(missingSession.status, 401)

  const revoked = await addMember(sc, 'review-revoked', 'viewer')
  const signedOut = await createApiClient(h.base).request('/api/auth/sign-out', {
    method: 'POST',
    cookie: revoked.cookie,
  })
  assert.equal(signedOut.status, 200)
  const revokedSession = await usageAs(revoked.cookie, sc, 'GET', '/reviews')
  assert.equal(revokedSession.status, 401)
}

export async function checkBudgetReviewAccess(
  h: TaskHarness,
  deps: { readonly usageAs: UsageAs; readonly addMember: AddMember },
): Promise<void> {
  const sc = await h.scenario('jm')
  const other = await h.scenario('ic')
  const reviewId = await createPermissionReview(h, sc)
  const member = await deps.addMember(sc, 'review-member', 'member')
  const viewer = await deps.addMember(sc, 'review-viewer', 'viewer')
  await assertRoleDenied(deps.usageAs, sc, reviewId, member)
  await assertRoleDenied(deps.usageAs, sc, reviewId, viewer)
  await assertCrossScopeDenied(h, deps.usageAs, sc, other, reviewId)
  await assertSessionDenied(h, deps.usageAs, deps.addMember, sc)
  const unchanged = bodyOf(await h.usage(sc, 'GET', `/reviews/${reviewId}?projectId=${sc.project.id}`), 200)
  assert.equal((unchanged.review as { status: string }).status, 'review_required')
  assert.equal((unchanged.actions as unknown[]).length, 0)
}

async function seedReviewCases(h: TaskHarness, sc: TaskScenario, userId: string, foreignId: string) {
  const { connectTaskDatabase } = (await import(
    new URL('../../dist/task-store.js', import.meta.url).href
  )) as typeof import('../../src/task-store.ts')
  const store = await connectTaskDatabase(h.space.runtimeEnv.OPTISENSUS_ASSETS_DATABASE_URL!)
  const { workspaceId, namespace: ownerNamespace, workbench } = sc.group
  const model = 'budget-review-visibility'
  const request = { taskKind: 'model_invocation', operation: 'text.generate' }
  const now = new Date()
  const base = { workspaceId, ownerNamespace, workbench, model, now }
  try {
    await store.setBudgetAccount({ ...base, userId, unit: DURATION, limitAmount: 500 })
    await store.createPricingRule({
      ...base,
      ...request,
      terms: [{ unit: DURATION, estimateAmount: 1, multiplierNumerator: 1, multiplierDenominator: 1 }],
    })
    // 模拟历史账本中的失效项目关联，不通过业务写接口授予外部项目权限。
    const seed = async (name: string, projectId: string) => {
      const taskId = name + '-' + workbench
      const scope = { workspaceId, ownerNamespace, workbench, projectId }
      await store.reserveCallBudget({ taskId, scope, userId, request, resolveModel: async () => model, now })
      await store.markBudgetReview(taskId, scope, 'usage_reference_missing', {
        executionId: null,
        usageId: null,
        now: new Date(),
      })
      const id = (await store.listReservations(taskId))[0]?.reviewId
      assert.ok(id)
      return id
    }
    const own = await seed('visible-review', sc.project.id)
    const unscoped = await seed('workspace-review', '')
    const foreign = await seed('foreign-review', foreignId)
    return { model, own, unscoped, foreign }
  } finally {
    await store.disconnect()
  }
}

export async function checkReviewProjects(h: TaskHarness) {
  const sc = await h.scenario('ic')
  const other = await h.scenario('jm')
  assert.notEqual(sc.group.workspaceId, other.group.workspaceId)
  const { own, unscoped, foreign, model } = await seedReviewCases(
    h,
    sc,
    sc.group.account.userId,
    other.project.id,
  )
  const query = (path: string) => h.usage(sc, 'GET', path)
  assert.equal((await query('/reviews/' + foreign)).status, 403)
  assert.equal((await query('/reviews?projectId=' + other.project.id)).status, 403)
  const queue = bodyOf(await query('/reviews?model=' + model), 200)
  const ids = (queue.reviews as { reviewId: string }[]).map((row) => row.reviewId)
  assert.deepEqual(ids.sort(), [own, unscoped].sort())
  assert.equal((queue.counts as { total: number }).total, 2)
  const summary = await usageClient(h).summary(sc, '?model=' + model)
  assert.deepEqual(summary.reservations.map((row) => row.taskId).sort(), [
    'visible-review-ic',
    'workspace-review-ic',
  ])
  const firstPage = bodyOf(await query('/summary?model=' + model + '&pageSize=1'), 200)
  assert.deepEqual(firstPage.counts, summary.counts)
  assert.deepEqual(firstPage.reservations, summary.reservations.slice(0, 1))
  assert.ok(summary.ledgerEntries.every((row) => row.taskId !== 'foreign-review-ic'))
  assert.equal((await usageClient(h).summary(sc, '?taskId=foreign-review-ic')).accounts.length, 0)
  assert.equal((await usageClient(h).summary(sc, '?projectId=' + other.project.id)).reservations.length, 0)
}

export async function checkReviewPrivacy(
  h: TaskHarness,
  usageAs: UsageAs,
  addMember: AddMember,
  change: (sc: TaskScenario, userId: string, role: 'viewer' | null) => Promise<void>,
) {
  const sc = await h.scenario('cy')
  const member = await addMember(sc, 'review-private', 'member')
  const { own } = await seedReviewCases(h, sc, member.userId, (await h.scenario('jm')).project.id)
  const body = {
    entitlementId: openingIdFor(sc.group.namespace),
    projectId: sc.project.id,
    expectedVersion: 1,
    action: 'release',
    reason: 'private-admin-reason',
    basis: 'private-admin-basis',
    idempotencyKey: 'private-admin-key',
  }
  const path = '/reviews/' + own
  bodyOf(await h.usage(sc, 'POST', path + '/actions', body), 200)
  const admin = bodyOf(await h.usage(sc, 'GET', path), 200)
  assert.equal((admin.actions as { basis: string }[])[0]?.basis, body.basis)
  const collaborator = await addMember(sc, 'review-shared', 'member')
  const shared = bodyOf(
    await usageAs(collaborator.cookie, sc, 'GET', '/summary?taskId=visible-review-cy'),
    200,
  )
  assert.deepEqual(shared.accounts, [])
  await checkSharedPages(h, sc, usageAs, collaborator.cookie, shared)
  assert.doesNotMatch(JSON.stringify(shared), /private-admin-/u)
  assert.equal((await usageAs(collaborator.cookie, sc, 'GET', path)).status, 404)
  const list = '/reviews?model=budget-review-visibility&status=all&limit=1'
  const adminPage = bodyOf(await h.usage(sc, 'GET', list), 200)
  assert.equal(typeof adminPage.nextCursor, 'string')
  const foreignCursor = list + '&cursor=' + encodeURIComponent(String(adminPage.nextCursor))
  bodyOf(await usageAs(collaborator.cookie, sc, 'GET', foreignCursor), 400)
  const empty = bodyOf(await usageAs(collaborator.cookie, sc, 'GET', list), 200)
  assert.deepEqual(empty.reviews, [])
  assert.equal(empty.nextCursor, null)
  const paths = [path, '/summary', '/summary?taskId=visible-review-cy']
  const read = (url: string) => usageAs(member.cookie, sc, 'GET', url)
  const mine = bodyOf(await read(list), 200)
  assert.equal(typeof mine.nextCursor, 'string')
  const continuation = list + '&cursor=' + encodeURIComponent(String(mine.nextCursor))
  for (const role of ['member', 'viewer'] as const) {
    if (role === 'viewer') await change(sc, member.userId, role)
    const page = bodyOf(await read(continuation), 200)
    assert.equal((page.reviews as unknown[]).length, 1)
    assert.equal(page.nextCursor, null)
    for (const url of paths) {
      const data = bodyOf(await read(url), 200)
      assert.ok((data.ledgerEntries as { kind: string }[]).some((row) => row.kind === 'release'))
      assert.doesNotMatch(JSON.stringify(data), /private-admin-|actorUserId|requestDigest|traceId/u)
    }
  }
  await change(sc, member.userId, null)
  for (const url of [...paths, '/reviews', continuation]) assert.equal((await read(url)).status, 403)
  assert.deepEqual(bodyOf(await h.usage(sc, 'GET', path), 200), admin)
}

async function checkSharedPages(
  h: TaskHarness,
  sc: TaskScenario,
  usageAs: UsageAs,
  cookie: string,
  shared: Record<string, unknown>,
) {
  const paged = '/summary?taskId=visible-review-cy&pageSize=1'
  let url = paged
  const ledger = []
  for (let i = 0; i < 10; i++) {
    const page = bodyOf(await usageAs(cookie, sc, 'GET', url), 200)
    assert.deepEqual(page.accounts, [])
    assert.deepEqual(page.totalsByUnit, [])
    assert.deepEqual(page.counts, shared.counts)
    assert.doesNotMatch(JSON.stringify(page), /private-admin-|actorUserId|requestDigest|traceId/u)
    ledger.push(...(page.ledgerEntries as unknown[]))
    if (page.nextCursor === null) break
    assert.ok(typeof page.nextCursor === 'string' && page.nextCursor.length > 0)
    url = paged + '&cursor=' + encodeURIComponent(page.nextCursor)
    if (i === 0) bodyOf(await h.usage(sc, 'GET', url), 400)
  }
  assert.deepEqual(ledger, shared.ledgerEntries)
}
