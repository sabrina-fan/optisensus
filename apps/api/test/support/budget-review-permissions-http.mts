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
