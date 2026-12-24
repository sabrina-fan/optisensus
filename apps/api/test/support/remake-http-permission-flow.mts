import assert from 'node:assert/strict'
import type { UploadedAsset } from './assets-http-flow.mts'
import {
  acceptInvitation,
  createActiveAccount,
  grantEntitlement,
  inviteMember,
} from './permissions-http-flow.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import { createNamedProject } from './projects-http-flow.mts'
import { assertNoRemakeLeaks, frameOf, referenceOf, referencesOf } from './remake-http-harness-assertions.mts'
import type {
  RemakeFrameView,
  RemakeHarness,
  RemakeReferenceView,
  RemakeScenario,
} from './remake-http-harness-types.mts'
import { importFreshReference } from './remake-http-flow-helpers.mts'

type PermissionFixture = {
  sc: RemakeScenario
  ctx: PermissionContext
  uploaded: UploadedAsset
  reference: RemakeReferenceView
  pending: RemakeFrameView
}

async function preparePermissionFixture(h: RemakeHarness): Promise<PermissionFixture> {
  const sc = await h.scenario('perm', 'ic')
  const { uploaded, reference } = await importFreshReference(h, sc, 101)
  const created = await h.createFrame(sc, reference.id, {
    timeSeconds: '0.5',
    requestKey: 'perm-frame',
  })
  assert.equal(created.status, 201, created.text)
  const pending = frameOf(created, 201)
  h.simulator.complete(pending.executionId!)
  const ready = frameOf(await h.reconcileFrame(sc, reference.id, pending.id), 200)
  assert.equal(ready.status, 'ready')
  const ctx = h.context()
  return { sc, ctx, uploaded, reference, pending }
}

async function verifyViewerReadOnly(h: RemakeHarness, input: PermissionFixture): Promise<void> {
  const { sc, ctx, uploaded, reference, pending } = input
  const viewer = await createActiveAccount(ctx, 'remake-viewer@example.test', '复刻只读成员')
  const invitationId = await inviteMember(
    ctx,
    sc.group.account.cookie,
    sc.group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  const viewerList = await h.listReferences(sc, { cookie: viewer.cookie })
  assert.equal(viewerList.status, 200, viewerList.text)
  assert.equal(referencesOf(viewerList).length, 1)
  const viewerGet = await h.getReference(sc, reference.id, { cookie: viewer.cookie })
  assert.equal(referenceOf(viewerGet, 200).id, reference.id)
  const viewerFrames = await h.listFrames(sc, reference.id)
  assert.equal(viewerFrames.status, 200)
  for (const attempt of [
    await h.importReference(
      sc,
      { assetId: uploaded.asset.id, versionId: uploaded.version.versionId },
      { cookie: viewer.cookie },
    ),
    await h.createFrame(
      sc,
      reference.id,
      { timeSeconds: '0.5', requestKey: 'viewer-write' },
      { cookie: viewer.cookie },
    ),
    await h.reconcileFrame(sc, reference.id, pending.id, { cookie: viewer.cookie }),
  ]) {
    assert.equal(attempt.status, 403, attempt.text)
    assert.equal((attempt.body as { code?: string }).code, 'ROLE_FORBIDDEN')
    assertNoRemakeLeaks(attempt)
  }
}

async function verifyCrossProjectIsolation(h: RemakeHarness, input: PermissionFixture): Promise<void> {
  const { sc, ctx, reference, pending } = input
  const otherProject = await createNamedProject(ctx, sc.group, '另一复刻项目')
  const otherList = await h.request(sc, '', { projectId: otherProject.id })
  assert.equal(otherList.status, 200)
  assert.equal(referencesOf(otherList).length, 0)
  for (const attempt of [
    await h.getReference(sc, reference.id, { projectId: otherProject.id }),
    await h.createFrame(
      sc,
      reference.id,
      { timeSeconds: '0.5', requestKey: 'cross-project' },
      { projectId: otherProject.id },
    ),
    await h.reconcileFrame(sc, reference.id, pending.id, { projectId: otherProject.id }),
    await h.getFrame(sc, reference.id, pending.id, { projectId: otherProject.id }),
  ]) {
    assert.equal(attempt.status, 404, attempt.text)
    assert.equal((attempt.body as { code?: string }).code, 'REMAKE_REFERENCE_NOT_FOUND')
    assertNoRemakeLeaks(attempt)
  }
}

async function verifyCrossWorkspaceAndWorkbenches(h: RemakeHarness, input: PermissionFixture): Promise<void> {
  const { sc, ctx, reference } = input
  const other = await h.scenario('other', 'ic')
  assert.equal(referencesOf(await h.listReferences(other)).length, 0)
  const foreign = await h.getReference(other, reference.id)
  assert.equal(foreign.status, 404)
  assert.equal((foreign.body as { code?: string }).code, 'REMAKE_REFERENCE_NOT_FOUND')
  assertNoRemakeLeaks(foreign)

  const icOnlyCy = await h.request(sc, '', { workbench: 'cy' })
  assert.equal(icOnlyCy.status, 403, icOnlyCy.text)
  assert.equal((icOnlyCy.body as { code?: string }).code, 'WORKBENCH_FORBIDDEN')

  const cyNamespace = await grantEntitlement(ctx, sc.group.account.cookie, sc.group.workspaceId, 'cy')
  assert.match(cyNamespace, /^ns_[a-f0-9]{32}$/u)
  const cyProject = await createNamedProject(ctx, { ...sc.group, workbench: 'cy' }, 'CY 工作台项目')
  const cyRoute = await h.request(sc, '', { workbench: 'cy', projectId: cyProject.id })
  assert.equal(cyRoute.status, 403, cyRoute.text)
  assert.equal((cyRoute.body as { code?: string }).code, 'REMAKE_WORKBENCH_FORBIDDEN')
  assertNoRemakeLeaks(cyRoute)
  const icStill = await h.listReferences(sc)
  assert.equal(icStill.status, 200)
  assert.equal(referencesOf(icStill).length, 1)
}

async function verifyMissingIds(h: RemakeHarness, input: PermissionFixture): Promise<void> {
  const { sc, reference } = input
  for (const path of ['/rr_missing', '/bad%20id']) {
    const missing = await h.request(sc, path)
    assert.equal(missing.status, 404, missing.text)
    assert.equal((missing.body as { code?: string }).code, 'REMAKE_REFERENCE_NOT_FOUND')
    assertNoRemakeLeaks(missing)
  }
  const missingFrame = await h.getFrame(sc, reference.id, 'rfb_missing')
  assert.equal(missingFrame.status, 404)
  assert.equal((missingFrame.body as { code?: string }).code, 'REMAKE_FRAME_NOT_FOUND')
  const missingReconcile = await h.reconcileFrame(sc, reference.id, 'rfb_missing')
  assert.equal(missingReconcile.status, 404)
  assert.equal((missingReconcile.body as { code?: string }).code, 'REMAKE_FRAME_NOT_FOUND')
}

export async function runPermissionFlow(h: RemakeHarness): Promise<void> {
  const fixture = await preparePermissionFixture(h)
  await verifyViewerReadOnly(h, fixture)
  await verifyCrossProjectIsolation(h, fixture)
  await verifyCrossWorkspaceAndWorkbenches(h, fixture)
  await verifyMissingIds(h, fixture)
}
