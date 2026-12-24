import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import {
  acceptInvitation,
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  roleForbiddenBody,
  type ActiveAccount,
  type PermissionContext,
} from './permissions-http-flow.mts'
import {
  createNamedProject,
  createSyntheticGroup,
  type ProjectIdentity,
  type SyntheticGroup,
} from './projects-http-flow.mts'
import {
  archiveBody,
  archiveViewOf,
  assertDeliverySafe,
  assertManifestConsistent,
  createArchive,
  deliveryItemSpec,
  deliveryPath,
  fetchGrant,
  getArchive,
  issueDownloadGrant,
  itemBody,
  listArchives,
  requestCreateArchive,
  type DeliveryArchiveView,
  type DeliveryItemSpec,
  type DeliveryItemView,
} from './delivery-http-flow.mts'

type ScopeFixture = {
  owner: ActiveAccount
  workspaceId: string
  icNamespace: string
  cyNamespace: string
  icGroup: SyntheticGroup
  cyGroup: SyntheticGroup
  icProjectA: ProjectIdentity
  icProjectB: ProjectIdentity
  cyProject: ProjectIdentity
  spec: DeliveryItemSpec
  archive: DeliveryArchiveView
  item: DeliveryItemView
  archiveBase: string
}

async function createScopeFixture(ctx: PermissionContext): Promise<ScopeFixture> {
  const owner = await createActiveAccount(ctx, 'sh007-scope-owner@example.test', 'SH007 越权负责人')
  const workspaceId = await createWorkspace(ctx, 'SH007 越权空间', owner.email)
  const icNamespace = await grantEntitlement(ctx, owner.cookie, workspaceId, 'ic')
  const cyNamespace = await grantEntitlement(ctx, owner.cookie, workspaceId, 'cy')
  const icGroup: SyntheticGroup = { account: owner, workspaceId, namespace: icNamespace, workbench: 'ic' }
  const cyGroup: SyntheticGroup = { account: owner, workspaceId, namespace: cyNamespace, workbench: 'cy' }
  const icProjectA = await createNamedProject(ctx, icGroup, 'SH-007 IC 项目 A')
  const icProjectB = await createNamedProject(ctx, icGroup, 'SH-007 IC 项目 B')
  const cyProject = await createNamedProject(ctx, cyGroup, 'SH-007 CY 项目')
  const spec = deliveryItemSpec('scope-canvas', 'canvas', 201, 'image/png')
  const archive = await createArchive(ctx, icGroup, icProjectA, [spec], { archiveDate: '2026-12-22' })
  assertManifestConsistent(archive)
  const item = archive.items[0]!
  const archiveBase = deliveryPath(icGroup, icProjectA.id)
  return {
    owner,
    workspaceId,
    icNamespace,
    cyNamespace,
    icGroup,
    cyGroup,
    icProjectA,
    icProjectB,
    cyProject,
    spec,
    archive,
    item,
    archiveBase,
  }
}

async function verifyCrossBoundary(ctx: PermissionContext, fixture: ScopeFixture): Promise<void> {
  const { owner, workspaceId, icNamespace, cyNamespace, icGroup, cyGroup, icProjectA, icProjectB } = fixture
  const { cyProject, archive, archiveBase } = fixture
  const crossWorkbench = await ctx.client.request(`${deliveryPath(cyGroup, cyProject.id)}/${archive.id}`, {
    cookie: owner.cookie,
  })
  const missingArchive = await ctx.client.request(`${archiveBase}/arc_missing`, { cookie: owner.cookie })
  assert.equal(crossWorkbench.status, 404)
  assert.equal(missingArchive.status, 404)
  assert.deepEqual(crossWorkbench.body, missingArchive.body)
  assert.equal(crossWorkbench.text, missingArchive.text)
  assert.equal((crossWorkbench.body as { code: string }).code, 'DELIVERY_ARCHIVE_NOT_FOUND')

  const crossProject = await ctx.client.request(
    `${deliveryPath(icGroup, icProjectB.id)}/${archive.id}/manifest`,
    { cookie: owner.cookie },
  )
  const missingManifest = await ctx.client.request(`${archiveBase}/arc_missing/manifest`, {
    cookie: owner.cookie,
  })
  assert.equal(crossProject.status, 404)
  assert.deepEqual(crossProject.body, missingManifest.body)
  assert.equal(crossProject.text, missingManifest.text)

  const outsider = await createSyntheticGroup(ctx, 'sh007-outsider', 'cy')
  const outsiderProject = await createNamedProject(ctx, outsider, 'SH-007 外部项目')
  const crossWorkspace = await ctx.client.request(`${archiveBase}?date=2026-12-22`, {
    cookie: outsider.account.cookie,
  })
  assert.equal(crossWorkspace.status, 403)
  assert.deepEqual(crossWorkspace.body, { code: 'WORKBENCH_FORBIDDEN', message: '无权访问该工作台' })
  for (const text of [icNamespace, cyNamespace, workspaceId, owner.userId]) {
    assert.ok(!crossWorkspace.text.includes(text))
  }
  const anonymous = await ctx.client.request(`${archiveBase}?date=2026-12-22`)
  assert.equal(anonymous.status, 401)
  assert.equal((anonymous.body as { code: string }).code, 'SESSION_REQUIRED')
  const outsiderArchive = await createArchive(ctx, outsider, outsiderProject, [
    deliveryItemSpec('outsider-video', 'video', 202, 'video/mp4'),
  ])
  assert.ok(outsiderArchive.id.startsWith('arc_'))
  assert.ok(icProjectA.id.startsWith('prj_'))
}

async function verifyViewerAccess(ctx: PermissionContext, fixture: ScopeFixture): Promise<void> {
  const { owner, workspaceId, icGroup, icProjectA, archive, item, spec, archiveBase } = fixture
  const viewer = await createActiveAccount(ctx, 'sh007-viewer@example.test', 'SH007 只读成员')
  const invitationId = await inviteMember(ctx, owner.cookie, workspaceId, viewer.email, 'viewer')
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  const viewerGroup: SyntheticGroup = { ...icGroup, account: viewer }
  const viewerList = await listArchives(ctx, viewerGroup, icProjectA, '?date=2026-12-22')
  assert.equal(viewerList.status, 200)
  assertDeliverySafe(viewerList, viewerGroup, [owner.userId])
  const viewerDetail = await getArchive(ctx, viewerGroup, icProjectA, archive.id)
  assert.equal(viewerDetail.status, 200)
  assertDeliverySafe(viewerDetail, viewerGroup, [owner.userId])
  const viewerGrant = await issueDownloadGrant(ctx, viewerGroup, icProjectA, archive.id, item.id)
  assertDeliverySafe(viewerGrant.response, viewerGroup, [owner.userId])
  assert.deepEqual((await fetchGrant(viewerGrant.grant)).bytes, spec.bytes)
  const viewerCreate = await requestCreateArchive(
    ctx,
    viewerGroup,
    icProjectA,
    archiveBody([deliveryItemSpec('viewer-forbidden', 'canvas', 203, 'image/png')], {
      archiveDate: '2026-12-22',
    }),
  )
  assert.equal(viewerCreate.status, 403)
  assert.deepEqual(viewerCreate.body, roleForbiddenBody)
  const viewerRetry = await ctx.client.request(`${archiveBase}/${archive.id}/retry`, {
    method: 'POST',
    cookie: viewer.cookie,
    body: {},
  })
  assert.equal(viewerRetry.status, 403)
  assert.deepEqual(viewerRetry.body, roleForbiddenBody)
}

async function verifyTamperRejected(ctx: PermissionContext, fixture: ScopeFixture): Promise<void> {
  const { workspaceId, icNamespace, icGroup, icProjectA, spec } = fixture
  const tamperedBody = {
    ...archiveBody([deliveryItemSpec('tampered', 'canvas', 204, 'image/png')], { archiveDate: '2026-12-22' }),
    workspaceId,
  }
  const tampered = await requestCreateArchive(ctx, icGroup, icProjectA, tamperedBody)
  assert.equal(tampered.status, 400)
  assert.equal((tampered.body as { code: string }).code, 'INVALID_DELIVERY_INPUT')
  const tamperedItem = await requestCreateArchive(ctx, icGroup, icProjectA, {
    archiveDate: '2026-12-22',
    items: [{ ...itemBody(spec), ownerNamespace: icNamespace }],
  })
  assert.equal(tamperedItem.status, 400)
  assert.equal((tamperedItem.body as { code: string }).code, 'INVALID_DELIVERY_INPUT')
}

async function verifyLocalPathsRejected(ctx: PermissionContext, fixture: ScopeFixture): Promise<void> {
  const { owner, icGroup, icProjectA, archiveBase, archive, spec } = fixture
  const forbiddenPath = join(tmpdir(), `optisensus-sh007-${randomUUID()}`)
  assert.equal(existsSync(forbiddenPath), false)
  const localPath = await requestCreateArchive(ctx, icGroup, icProjectA, {
    ...archiveBody([deliveryItemSpec('local-path', 'canvas', 205, 'image/png')], {
      archiveDate: '2026-12-22',
    }),
    outputDirectory: forbiddenPath,
  })
  assert.equal(localPath.status, 400)
  assert.equal((localPath.body as { code: string }).code, 'DELIVERY_LOCAL_PATH_FORBIDDEN')
  const localItemPath = await requestCreateArchive(ctx, icGroup, icProjectA, {
    archiveDate: '2026-12-22',
    items: [{ ...itemBody(spec), localPath: forbiddenPath }],
  })
  assert.equal(localItemPath.status, 400)
  assert.equal((localItemPath.body as { code: string }).code, 'DELIVERY_LOCAL_PATH_FORBIDDEN')
  const localRetry = await ctx.client.request(`${archiveBase}/${archive.id}/retry`, {
    method: 'POST',
    cookie: owner.cookie,
    body: { outputDirectory: forbiddenPath },
  })
  assert.equal(localRetry.status, 400)
  assert.equal((localRetry.body as { code: string }).code, 'DELIVERY_LOCAL_PATH_FORBIDDEN')
  assert.equal(existsSync(forbiddenPath), false)
  const afterRejected = await getArchive(ctx, icGroup, icProjectA, archive.id)
  assert.deepEqual(archiveViewOf(afterRejected, 200), archive)
}

async function verifyMissingItem(ctx: PermissionContext, fixture: ScopeFixture): Promise<void> {
  const { owner, archiveBase, archive } = fixture
  const missingItemPath = `${archiveBase}/${archive.id}/items/dit_missing/download-grants`
  const missingItem = await ctx.client.request(missingItemPath, {
    method: 'POST',
    cookie: owner.cookie,
    body: {},
  })
  assert.equal(missingItem.status, 404)
  assert.equal((missingItem.body as { code: string }).code, 'DELIVERY_ITEM_NOT_FOUND')
}

async function verifyRevocation(ctx: PermissionContext, platform: AssetsPlatformStub): Promise<void> {
  const revokeGroup = await createSyntheticGroup(ctx, 'sh007-revoke', 'ic')
  const revokeProject = await createNamedProject(ctx, revokeGroup, 'SH-007 撤销项目')
  const revokeArchive = await createArchive(ctx, revokeGroup, revokeProject, [
    deliveryItemSpec('revoke-canvas', 'canvas', 206, 'image/png'),
  ])
  const revokeItem = revokeArchive.items[0]!
  const revoked = await ctx.client.request(`/v1/workspaces/${revokeGroup.workspaceId}/entitlements/ic`, {
    method: 'DELETE',
    cookie: revokeGroup.account.cookie,
  })
  assert.equal(revoked.status, 200)
  const revokedList = await listArchives(ctx, revokeGroup, revokeProject)
  assert.equal(revokedList.status, 403)
  assert.deepEqual(revokedList.body, { code: 'WORKBENCH_FORBIDDEN', message: '无权访问该工作台' })
  const revokedGrant = await ctx.client.request(
    `${deliveryPath(revokeGroup, revokeProject.id)}/${revokeArchive.id}/items/${revokeItem.id}/download-grants`,
    { method: 'POST', cookie: revokeGroup.account.cookie, body: {} },
  )
  assert.equal(revokedGrant.status, 403)
  assert.deepEqual(revokedGrant.body, { code: 'WORKBENCH_FORBIDDEN', message: '无权访问该工作台' })
  for (const text of [revokeGroup.namespace, revokeGroup.workspaceId]) {
    assert.ok(!revokedList.text.includes(text))
    assert.ok(!revokedGrant.text.includes(text))
  }
  assert.ok(
    platform.activeHolds(revokeItem.versionId!).includes(`delivery:${revokeArchive.id}:${revokeItem.id}`),
  )
  assert.ok(revokeArchive.id.startsWith('arc_'))
}

export async function runScopeDenialScenario(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
): Promise<void> {
  const fixture = await createScopeFixture(ctx)
  await verifyCrossBoundary(ctx, fixture)
  await verifyViewerAccess(ctx, fixture)
  await verifyTamperRejected(ctx, fixture)
  await verifyLocalPathsRejected(ctx, fixture)
  await verifyMissingItem(ctx, fixture)
  await verifyRevocation(ctx, platform)
}
