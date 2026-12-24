import assert from 'node:assert/strict'
import {
  assertNoAssetLeak,
  assetsPath,
  listProjectAssets,
  readGrantBytes,
  requestReadGrant,
  syntheticPng,
  uploadNewAsset,
  type UploadedAsset,
} from './assets-http-flow.mts'
import type { AssetScenario } from './assets-http-scenarios.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import {
  acceptInvitation,
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  listProjects,
  projectsPath,
} from './permissions-http-flow.mts'
import { createNamedProject, type ProjectIdentity, type SyntheticGroup } from './projects-http-flow.mts'

export type IsolationScenario = {
  ctx: AssetScenario['ctx']
  platform: AssetsPlatformStub
  workspaceId: string
  account: SyntheticGroup['account']
  icNamespace: string
  cyNamespace: string
  icGroup: SyntheticGroup
  cyGroup: SyntheticGroup
  icProject: ProjectIdentity
  cyProject: ProjectIdentity
  icAsset: UploadedAsset
  cyAsset: UploadedAsset
}

export async function prepareIsolation(base: AssetScenario): Promise<IsolationScenario> {
  const { ctx, platform } = base
  const account = await createActiveAccount(ctx, 'assets-close@example.test', '素材关闭测试')
  const workspaceId = await createWorkspace(ctx, '素材关闭空间', account.email)
  const icNamespace = await grantEntitlement(ctx, account.cookie, workspaceId, 'ic')
  const cyNamespace = await grantEntitlement(ctx, account.cookie, workspaceId, 'cy')
  const icGroup: SyntheticGroup = { account, workspaceId, namespace: icNamespace, workbench: 'ic' }
  const cyGroup: SyntheticGroup = { account, workspaceId, namespace: cyNamespace, workbench: 'cy' }
  const icProject = await createNamedProject(ctx, icGroup, 'IC 项目')
  const cyProject = await createNamedProject(ctx, cyGroup, 'CY 项目')
  const icAsset = await uploadNewAsset(ctx, icGroup, icProject, {
    fileName: 'IC 关闭.png',
    bytes: syntheticPng(31),
    name: 'IC 关闭素材',
    category: 'image',
    purpose: 'reference',
  })
  const cyAsset = await uploadNewAsset(ctx, cyGroup, cyProject, {
    fileName: 'CY 保留.png',
    bytes: syntheticPng(32),
    name: 'CY 保留素材',
    category: 'image',
    purpose: 'reference',
  })
  return {
    ctx,
    platform,
    workspaceId,
    account,
    icNamespace,
    cyNamespace,
    icGroup,
    cyGroup,
    icProject,
    cyProject,
    icAsset,
    cyAsset,
  }
}

export async function assertEntitlementRevoked(s: IsolationScenario): Promise<void> {
  const icHolds = s.platform.activeHolds(s.icAsset.version.versionId)
  assert.equal(icHolds.length, 2)
  const revoked = await s.ctx.client.request(`/v1/workspaces/${s.workspaceId}/entitlements/ic`, {
    method: 'DELETE',
    cookie: s.account.cookie,
  })
  assert.equal(revoked.status, 200)
  const icList = await s.ctx.client.request(`${projectsPath(s.workspaceId, 'ic')}/${s.icProject.id}/assets`, {
    cookie: s.account.cookie,
  })
  assert.equal(icList.status, 403)
  assert.deepEqual(icList.body, { code: 'WORKBENCH_FORBIDDEN', message: '无权访问该工作台' })
  assertNoAssetLeak(icList, [s.icNamespace, s.cyNamespace])
  const icRead = await requestReadGrant(
    s.ctx,
    s.icGroup,
    s.icProject,
    s.icAsset.asset.id,
    s.icAsset.version.versionId,
  )
  assert.equal(icRead.status, 403)
  assert.deepEqual(icRead.body, { code: 'WORKBENCH_FORBIDDEN', message: '无权访问该工作台' })
  assert.deepEqual(s.platform.activeHolds(s.icAsset.version.versionId), icHolds)
  assert.equal(s.platform.version(s.icAsset.version.versionId)?.status, 'ready')
  const cyRead = await requestReadGrant(
    s.ctx,
    s.cyGroup,
    s.cyProject,
    s.cyAsset.asset.id,
    s.cyAsset.version.versionId,
  )
  assert.equal(cyRead.status, 201)
  assertNoAssetLeak(cyRead, [s.icNamespace, s.cyNamespace])
  assert.deepEqual((await readGrantBytes(cyRead)).bytes, s.cyAsset.bytes)
  const cyList = await listProjectAssets(s.ctx, s.cyGroup, s.cyProject)
  assert.equal(cyList.status, 200)
  assert.equal((cyList.body as { assets: unknown[] }).assets.length, 1)
}

export async function assertViewerReadOnly(s: IsolationScenario): Promise<void> {
  const viewer = await createActiveAccount(s.ctx, 'assets-viewer@example.test', '素材只读成员')
  const invitationId = await inviteMember(s.ctx, s.account.cookie, s.workspaceId, viewer.email, 'viewer')
  await acceptInvitation(s.ctx, viewer.cookie, invitationId)
  const viewerGroup: SyntheticGroup = {
    account: viewer,
    workspaceId: s.workspaceId,
    namespace: s.cyNamespace,
    workbench: 'cy',
  }
  const viewerProjects = await listProjects(s.ctx, viewer.cookie, s.workspaceId, 'cy')
  assert.equal(viewerProjects.canWrite, false)
  const viewerUpload = await s.ctx.client.request(`${assetsPath(viewerGroup, s.cyProject.id)}/uploads`, {
    method: 'POST',
    cookie: viewer.cookie,
    body: { fileName: '禁止.png', contentType: 'image/png', byteSize: 24 },
  })
  assert.equal(viewerUpload.status, 403)
  assert.deepEqual(viewerUpload.body, { code: 'ROLE_FORBIDDEN', message: '当前角色无权执行该操作' })
  const viewerList = await listProjectAssets(s.ctx, viewerGroup, s.cyProject)
  assert.equal(viewerList.status, 200)
  const viewerRead = await requestReadGrant(
    s.ctx,
    viewerGroup,
    s.cyProject,
    s.cyAsset.asset.id,
    s.cyAsset.version.versionId,
  )
  assert.equal(viewerRead.status, 201)
  assert.deepEqual((await readGrantBytes(viewerRead)).bytes, s.cyAsset.bytes)
  const viewerDelete = await s.ctx.client.request(
    `${assetsPath(viewerGroup, s.cyProject.id)}/${s.cyAsset.asset.id}`,
    { method: 'DELETE', cookie: viewer.cookie },
  )
  assert.equal(viewerDelete.status, 403)
  assert.deepEqual(viewerDelete.body, { code: 'ROLE_FORBIDDEN', message: '当前角色无权执行该操作' })
}
