import assert from 'node:assert/strict'
import type { TestSpace } from '@optisensus/database'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  acceptInvitation,
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  roleForbiddenBody,
  workbenchForbiddenBody,
} from './permissions-http-flow.mts'
import { createNamedProject, createSyntheticGroup } from './projects-http-flow.mts'
import { icImageBytes, jmArchive, jmTask } from './imports-archive-fixtures.mts'
import {
  assertImportResponseSafe,
  assertMediaHeld,
  assetTablesInScope,
  confirmOkOf,
  confirmRequest,
  getImportRequest,
  icSingleImageArchive,
  importsPath,
  importRowsInScope,
  mediaByMember,
  preflightOkOf,
  preflightRequest,
  preflightRowById,
  preflightRowsInScope,
  projectAssetsOf,
  projectListOf,
  readImportedMediaBytes,
  readMediaGrantResponse,
  uploadCreateCount,
  type ImportView,
  type PreflightView,
} from './imports-http-fixtures.mts'

type Scenario = { ctx: PermissionContext; space: TestSpace; platform: AssetsPlatformStub }

function variantPng(): Buffer {
  const bytes = Buffer.from(icImageBytes())
  bytes[bytes.length - 1] = 0x55
  return bytes
}

export async function runCompensationScenario(input: Scenario): Promise<void> {
  const { ctx, space, platform } = input
  const group = await createSyntheticGroup(ctx, 'pl006-compensate', 'ic')
  const existing = await createNamedProject(ctx, group, '既有项目')
  const archive1 = icSingleImageArchive({
    projectId: 'ic-fail-1',
    title: '失败重试工程',
    updatedAt: '2026-12-24T07:00:00.000Z',
  })
  const preflight1 = preflightOkOf(await preflightRequest(ctx, group, archive1))
  const uploadsBefore = uploadCreateCount(platform)
  platform.failNext('complete')
  const completeFailed = await confirmRequest(ctx, group, preflight1.id, archive1)
  assert.equal(completeFailed.status, 503, completeFailed.text)
  assert.equal((completeFailed.body as { code?: string }).code, 'PLATFORM_UNAVAILABLE')
  assertImportResponseSafe(completeFailed, [group.namespace, group.workspaceId])
  assert.deepEqual(
    (await projectListOf(ctx, group)).map((project) => project.id),
    [existing.id],
  )
  assert.equal((await importRowsInScope(space, group)).length, 0)
  assert.equal((await preflightRowById(space, preflight1.id))?.status, 'pending')
  let tables = await assetTablesInScope(space, group)
  assert.equal(tables.assets.length + tables.links.length + tables.references.length, 0)
  assert.equal(uploadCreateCount(platform), uploadsBefore + 1)
  const retried = confirmOkOf(await confirmRequest(ctx, group, preflight1.id, archive1), false).imports[0]!
  assert.equal((await projectListOf(ctx, group)).length, 2)
  assert.equal((await preflightRowById(space, preflight1.id))?.status, 'completed')
  assert.equal((await importRowsInScope(space, group)).length, 1)
  assertMediaHeld(platform, retried.report.media[0]!)
  await readImportedMediaBytes(ctx, group, retried.project.id, retried.report.media[0]!)
  const archive2 = icSingleImageArchive({
    projectId: 'ic-fail-2',
    title: '持有中断工程',
    updatedAt: '2026-12-24T07:10:00.000Z',
    imageBytes: variantPng(),
  })
  const preflight2 = preflightOkOf(await preflightRequest(ctx, group, archive2))
  const uploadsBeforeHold = uploadCreateCount(platform)
  platform.failNext('hold')
  const holdFailed = await confirmRequest(ctx, group, preflight2.id, archive2)
  assert.equal(holdFailed.status, 503, holdFailed.text)
  assert.equal((holdFailed.body as { code?: string }).code, 'PLATFORM_UNAVAILABLE')
  assert.equal((await projectListOf(ctx, group)).length, 2)
  assert.equal((await importRowsInScope(space, group)).length, 1)
  assert.equal((await preflightRowById(space, preflight2.id))?.status, 'pending')
  tables = await assetTablesInScope(space, group)
  assert.equal(tables.assets.length, 1)
  assert.equal(tables.links.length, 1)
  assert.equal(tables.references.length, 1)
  assert.equal(uploadCreateCount(platform), uploadsBeforeHold + 1)
  const retried2 = confirmOkOf(await confirmRequest(ctx, group, preflight2.id, archive2), false).imports[0]!
  assert.equal((await projectListOf(ctx, group)).length, 3)
  assert.equal((await importRowsInScope(space, group)).length, 2)
  assert.equal((await preflightRowById(space, preflight2.id))?.status, 'completed')
  assertMediaHeld(platform, retried2.report.media[0]!)
  await readImportedMediaBytes(ctx, group, retried2.project.id, retried2.report.media[0]!)
  const projects = await projectListOf(ctx, group)
  assert.ok(projects.some((project) => project.id === existing.id && project.name === '既有项目'))
}

export async function runCrossScopeIsolationScenario(input: Scenario): Promise<void> {
  const { ctx, space, platform } = input
  const groupA = await createSyntheticGroup(ctx, 'pl006-scope-a', 'ic')
  const archive = icSingleImageArchive({
    projectId: 'ic-scope-a',
    title: '范围A工程',
    updatedAt: '2026-12-24T06:00:00.000Z',
  })
  const preflightA = preflightOkOf(await preflightRequest(ctx, groupA, archive))
  const itemA = confirmOkOf(await confirmRequest(ctx, groupA, preflightA.id, archive), false).imports[0]!
  const mediaA = itemA.report.media[0]!
  const groupB = await createSyntheticGroup(ctx, 'pl006-scope-b', 'ic')
  const uploadsBeforeB = uploadCreateCount(platform)
  const preflightB = preflightOkOf(await preflightRequest(ctx, groupB, archive))
  assert.equal(preflightB.expectedWrites.reusableAssetVersions, 0)
  assert.equal(preflightB.expectedWrites.uploads, 1)
  assert.equal(preflightB.expectedWrites.mediaFiles, 1)
  const itemB = confirmOkOf(await confirmRequest(ctx, groupB, preflightB.id, archive), false).imports[0]!
  const mediaB = itemB.report.media[0]!
  assert.equal(uploadCreateCount(platform), uploadsBeforeB + 1)
  assert.equal(mediaB.reused, false)
  assert.notEqual(mediaB.assetId, mediaA.assetId)
  assert.notEqual(mediaB.versionLinkId, mediaA.versionLinkId)
  assert.notEqual(mediaB.platformVersionId, mediaA.platformVersionId)
  const tablesB = await assetTablesInScope(space, groupB)
  assert.equal(tablesB.assets.length, 1)
  assert.equal(tablesB.links.length, 1)
  assert.equal(tablesB.references.length, 1)
  const foreignGrant = await readMediaGrantResponse(ctx, groupB, itemB.project.id, mediaA)
  assert.ok([403, 404].includes(foreignGrant.status))
  assert.ok(!foreignGrant.text.includes(itemA.project.id))
  const foreignImport = await getImportRequest(ctx, groupB, itemA.id)
  assert.equal(foreignImport.status, 404)
  assert.equal((foreignImport.body as { code?: string }).code, 'IMPORT_NOT_FOUND')
  const foreignConfirm = await confirmRequest(ctx, groupB, preflightA.id, archive)
  assert.equal(foreignConfirm.status, 404)
  assert.equal((foreignConfirm.body as { code?: string }).code, 'IMPORT_PREFLIGHT_NOT_FOUND')
  assert.equal((await getImportRequest(ctx, groupA, itemB.id)).status, 404)
  await verifyCrossWorkbench(input)
}

async function verifyCrossWorkbench(input: Scenario): Promise<void> {
  const { ctx, space, platform } = input
  const account = await createActiveAccount(ctx, 'pl006-crosswb@example.test', 'PL006 跨工作台成员')
  const workspaceId = await createWorkspace(ctx, 'PL006 跨工作台空间', account.email)
  const nsIc = await grantEntitlement(ctx, account.cookie, workspaceId, 'ic')
  const nsJm = await grantEntitlement(ctx, account.cookie, workspaceId, 'jm')
  assert.notEqual(nsIc, nsJm)
  const icGroup: SyntheticGroup = { account, workspaceId, namespace: nsIc, workbench: 'ic' }
  const jmGroup: SyntheticGroup = { account, workspaceId, namespace: nsJm, workbench: 'jm' }
  const icArchiveBytes = icSingleImageArchive({
    projectId: 'ic-cross-1',
    title: '跨工作台IC工程',
    updatedAt: '2026-12-24T06:20:00.000Z',
  })
  const icPreflight = preflightOkOf(await preflightRequest(ctx, icGroup, icArchiveBytes))
  const icItem = confirmOkOf(await confirmRequest(ctx, icGroup, icPreflight.id, icArchiveBytes), false)
    .imports[0]!
  const icMedia = icItem.report.media[0]!
  const jmBytes = jmArchive({ task: jmTask({ id: 'b2c3d4e5f6a1', name: '跨工作台JM工程' }) })
  const uploadsBeforeJm = uploadCreateCount(platform)
  const jmPreflight = preflightOkOf(await preflightRequest(ctx, jmGroup, jmBytes))
  assert.equal(jmPreflight.expectedWrites.reusableAssetVersions, 0)
  assert.equal(jmPreflight.expectedWrites.uploads, 6)
  assert.equal(jmPreflight.expectedWrites.mediaFiles, 6)
  const jmItem = confirmOkOf(await confirmRequest(ctx, jmGroup, jmPreflight.id, jmBytes), false).imports[0]!
  assert.equal(uploadCreateCount(platform), uploadsBeforeJm + 6)
  const jmScene = mediaByMember(jmItem, '场景选款图.png')
  assert.equal(jmScene.sha256, icMedia.sha256)
  assert.equal(jmScene.reused, false)
  assert.notEqual(jmScene.assetId, icMedia.assetId)
  assert.notEqual(jmScene.platformVersionId, icMedia.platformVersionId)
  const jmTables = await assetTablesInScope(space, jmGroup)
  assert.equal(jmTables.assets.length, 6)
  const foreignGrant = await readMediaGrantResponse(ctx, jmGroup, jmItem.project.id, {
    ...icMedia,
    assetId: icMedia.assetId,
    platformVersionId: icMedia.platformVersionId,
  })
  assert.ok([403, 404].includes(foreignGrant.status))
  const foreignImport = await getImportRequest(ctx, jmGroup, icItem.id)
  assert.equal(foreignImport.status, 404)
  assert.equal((foreignImport.body as { code?: string }).code, 'IMPORT_NOT_FOUND')
  const foreignConfirm = await confirmRequest(ctx, jmGroup, icPreflight.id, icArchiveBytes)
  assert.equal(foreignConfirm.status, 404)
  assert.equal((foreignConfirm.body as { code?: string }).code, 'IMPORT_PREFLIGHT_NOT_FOUND')
  assert.equal((await getImportRequest(ctx, icGroup, icItem.id)).status, 200)
}

type AuthInput = {
  group: SyntheticGroup
  preflight: PreflightView
  item: ImportView
  archive: Buffer
}

async function addViewer(ctx: PermissionContext, group: SyntheticGroup): Promise<SyntheticGroup> {
  const viewer = await createActiveAccount(ctx, 'pl006-viewer@example.test', 'PL006 只读成员')
  const invitationId = await inviteMember(
    ctx,
    group.account.cookie,
    group.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ctx, viewer.cookie, invitationId)
  return {
    account: viewer,
    workspaceId: group.workspaceId,
    namespace: group.namespace,
    workbench: 'ic',
  }
}

async function verifyViewerAccess(
  input: Scenario,
  data: AuthInput & { viewerGroup: SyntheticGroup; uploadsBefore: number },
): Promise<void> {
  const { ctx, platform } = input
  const { group, viewerGroup, preflight, item, archive, uploadsBefore } = data
  const media = item.report.media[0]!
  const viewerPreflight = await preflightRequest(ctx, viewerGroup, archive)
  assert.equal(viewerPreflight.status, 403)
  assert.deepEqual(viewerPreflight.body, roleForbiddenBody)
  const viewerConfirm = await confirmRequest(ctx, viewerGroup, preflight.id, archive)
  assert.equal(viewerConfirm.status, 403)
  assert.deepEqual(viewerConfirm.body, roleForbiddenBody)
  assert.equal(uploadCreateCount(platform), uploadsBefore)
  const viewerImport = await getImportRequest(ctx, viewerGroup, item.id)
  assert.equal(viewerImport.status, 200)
  assertImportResponseSafe(viewerImport, [group.namespace, group.workspaceId])
  const viewerAssets = await projectAssetsOf(ctx, viewerGroup, item.project.id)
  assert.equal(viewerAssets.length, 1)
  await readImportedMediaBytes(ctx, viewerGroup, item.project.id, media, viewerGroup.account.cookie)
}

async function verifyOutsiderAccess(
  input: Scenario,
  data: AuthInput & { outsiderGroup: SyntheticGroup },
): Promise<void> {
  const { ctx } = input
  const { group, outsiderGroup, preflight, archive } = data
  const outsiderRead = await getImportRequest(ctx, outsiderGroup, data.item.id)
  assert.equal(outsiderRead.status, 403)
  assert.deepEqual(outsiderRead.body, workbenchForbiddenBody)
  const outsiderConfirm = await confirmRequest(ctx, outsiderGroup, preflight.id, archive)
  assert.equal(outsiderConfirm.status, 403)
  assert.deepEqual(outsiderConfirm.body, workbenchForbiddenBody)
  assert.equal(group.workspaceId, outsiderGroup.workspaceId)
}

async function verifyTamperedRequests(ctx: PermissionContext, data: AuthInput): Promise<void> {
  const { group, preflight, archive } = data
  const anonymous = await ctx.client.request(`${importsPath(group)}/${data.item.id}`)
  assert.equal(anonymous.status, 401)
  const anonymousPreflight = await ctx.client.request(`${importsPath(group)}/preflight`, {
    method: 'POST',
    body: { archiveBase64: archive.toString('base64') },
  })
  assert.equal(anonymousPreflight.status, 401)
  const tamperedPreflight = await ctx.client.request(`${importsPath(group)}/preflight`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: {
      archiveBase64: archive.toString('base64'),
      fileName: 'tampered.zip',
      workspaceId: 'ws_other',
    },
  })
  assert.equal(tamperedPreflight.status, 400)
  assert.deepEqual(tamperedPreflight.body, { code: 'INVALID_INPUT', message: '请求参数不合法' })
  const tamperedConfirm = await ctx.client.request(`${importsPath(group)}/confirm`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: {
      preflightId: preflight.id,
      archiveBase64: archive.toString('base64'),
      workbench: 'jm',
    },
  })
  assert.equal(tamperedConfirm.status, 400)
  assert.deepEqual(tamperedConfirm.body, { code: 'INVALID_INPUT', message: '请求参数不合法' })
}

export async function runAuthorizationScenario(input: Scenario): Promise<void> {
  const { ctx, space, platform } = input
  const group = await createSyntheticGroup(ctx, 'pl006-auth', 'ic')
  const archive = icSingleImageArchive({
    projectId: 'ic-auth-1',
    title: '权限验证工程',
    updatedAt: '2026-12-24T09:00:00.000Z',
  })
  const preflight = preflightOkOf(await preflightRequest(ctx, group, archive))
  const item = confirmOkOf(await confirmRequest(ctx, group, preflight.id, archive), false).imports[0]!
  const uploadsBefore = uploadCreateCount(platform)
  const viewerGroup = await addViewer(ctx, group)
  const data: AuthInput = { group, preflight, item, archive }
  await verifyViewerAccess(input, { ...data, viewerGroup, uploadsBefore })
  const outsider = await createSyntheticGroup(ctx, 'pl006-outsider', 'ic')
  const outsiderGroup: SyntheticGroup = {
    account: outsider.account,
    workspaceId: group.workspaceId,
    namespace: group.namespace,
    workbench: 'ic',
  }
  await verifyOutsiderAccess(input, { ...data, outsiderGroup })
  await verifyTamperedRequests(ctx, data)
  assert.equal(uploadCreateCount(platform), uploadsBefore)
  assert.equal((await importRowsInScope(space, group)).length, 1)
  assert.equal((await preflightRowsInScope(space, group)).length, 1)
  assert.equal((await projectListOf(ctx, group)).length, 1)
}
