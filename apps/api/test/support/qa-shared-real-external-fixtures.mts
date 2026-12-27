import assert from 'node:assert/strict'
import { signActorToken } from '../../../../tools/dev/integration/identity-token.mts'
import {
  assetsPath,
  readGrantBytes,
  requestReadGrant,
  syntheticPng,
  uploadNewAsset,
  type UploadedAsset,
} from './assets-http-flow.mts'
import {
  acceptInvitation,
  assertProjectForbidden,
  assertRoleForbidden,
  assertWorkbenchForbidden,
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  inviteMember,
  listProjects,
  projectsPath,
  type ActiveAccount,
} from './permissions-http-flow.mts'
import { createNamedProject, type ProjectIdentity, type SyntheticGroup } from './projects-http-flow.mts'
import type { QaLoadEnvironment } from './qa-load-environment.mts'
import {
  WORKBENCHES,
  newRunId,
  platformErrorCode,
  platformJson,
  shortTag,
  type Workbench,
} from './qa-shared-real-external-common.mts'

export type RealWorkspace = {
  readonly context: QaLoadEnvironment['ctx']
  readonly account: ActiveAccount
  readonly workspaceId: string
  readonly namespaces: Record<Workbench, string>
  readonly groups: Record<Workbench, SyntheticGroup>
  readonly projects: Record<Workbench, ProjectIdentity>
  readonly assets: Record<Workbench, UploadedAsset>
  readonly cySecondVersion: UploadedAsset
}

export async function prepareRealWorkspace(
  env: QaLoadEnvironment,
  runId: string,
  fileNames: readonly string[],
  onNamespace: (namespace: string) => void,
): Promise<RealWorkspace> {
  const tag = shortTag(runId)
  const account = await createActiveAccount(env.ctx, `qa-shared-${tag}@example.test`, `QA-SHARED ${tag}`)
  const workspaceId = await createWorkspace(env.ctx, `QA-SHARED ${tag} 空间`, account.email)
  const namespaces = {} as Record<Workbench, string>
  const groups = {} as Record<Workbench, SyntheticGroup>
  const projects = {} as Record<Workbench, ProjectIdentity>
  const assets = {} as Record<Workbench, UploadedAsset>
  for (const [index, workbench] of WORKBENCHES.entries()) {
    const namespace = await grantEntitlement(env.ctx, account.cookie, workspaceId, workbench)
    onNamespace(namespace)
    const group: SyntheticGroup = { account, workspaceId, namespace, workbench }
    const project = await createNamedProject(env.ctx, group, `真实 COS 同名工程 ${index + 1}`)
    namespaces[workbench] = namespace
    groups[workbench] = group
    projects[workbench] = project
    assets[workbench] = await uploadNewAsset(env.ctx, group, project, {
      fileName: fileNames[index]!,
      bytes: syntheticPng(151 + index),
      name: `真实 COS 同名素材 ${index + 1}`,
      category: 'image',
      purpose: 'reference',
    })
  }
  assert.equal(new Set(Object.values(namespaces)).size, WORKBENCHES.length)
  assert.equal(new Set(Object.values(projects).map((project) => project.id)).size, WORKBENCHES.length)
  const cySecondVersion = await uploadNewAsset(env.ctx, groups.cy, projects.cy, {
    fileName: fileNames[3]!,
    bytes: syntheticPng(171),
    name: `真实 COS 同名素材 ${WORKBENCHES.length}`,
    category: 'image',
    purpose: 'reference',
    assetId: assets.cy.asset.id,
  })
  assert.equal(cySecondVersion.asset.id, assets.cy.asset.id)
  assert.notEqual(cySecondVersion.version.versionId, assets.cy.version.versionId)
  return { context: env.ctx, account, workspaceId, namespaces, groups, projects, assets, cySecondVersion }
}

export async function assertReadableOriginal(
  ws: RealWorkspace,
  workbench: Workbench,
  asset: UploadedAsset,
): Promise<void> {
  const previewGrant = await requestReadGrant(
    ws.context,
    ws.groups[workbench],
    ws.projects[workbench],
    asset.asset.id,
    asset.version.versionId,
    'preview',
  )
  const preview = await readGrantBytes(previewGrant)
  assert.equal(preview.status, 200)
  assert.deepEqual(preview.bytes, asset.bytes)

  const rangeGrant = await requestReadGrant(
    ws.context,
    ws.groups[workbench],
    ws.projects[workbench],
    asset.asset.id,
    asset.version.versionId,
    'transfer',
  )
  const range = await readGrantBytes(rangeGrant, 'bytes=0-7')
  assert.equal(range.status, 206)
  assert.deepEqual(range.bytes, asset.bytes.subarray(0, 8))
}

export async function assertViewerIsReadOnly(ws: RealWorkspace): Promise<void> {
  const tag = shortTag(newRunId())
  const viewer = await createActiveAccount(
    ws.context,
    `qa-shared-viewer-${tag}@example.test`,
    `QA-SHARED viewer ${tag}`,
  )
  const invitationId = await inviteMember(
    ws.context,
    ws.account.cookie,
    ws.workspaceId,
    viewer.email,
    'viewer',
  )
  await acceptInvitation(ws.context, viewer.cookie, invitationId)
  const viewerGroup: SyntheticGroup = { ...ws.groups.cy, account: viewer }
  const read = await requestReadGrant(
    ws.context,
    viewerGroup,
    ws.projects.cy,
    ws.assets.cy.asset.id,
    ws.assets.cy.version.versionId,
    'preview',
  )
  const downloaded = await readGrantBytes(read)
  assert.equal(downloaded.status, 200)
  assert.deepEqual(downloaded.bytes, ws.assets.cy.bytes)

  const upload = await ws.context.client.request(`${assetsPath(ws.groups.cy, ws.projects.cy.id)}/uploads`, {
    method: 'POST',
    cookie: viewer.cookie,
    body: { fileName: 'viewer-denied.png', contentType: 'image/png', byteSize: 24 },
  })
  assertRoleForbidden(upload)
  const deleted = await ws.context.client.request(
    `${assetsPath(ws.groups.cy, ws.projects.cy.id)}/${ws.assets.cy.asset.id}`,
    { method: 'DELETE', cookie: viewer.cookie },
  )
  assertRoleForbidden(deleted)
}

export async function assertCrossScopeDenied(env: QaLoadEnvironment, ws: RealWorkspace): Promise<void> {
  for (const workbench of WORKBENCHES) {
    for (const other of WORKBENCHES) {
      if (other === workbench) continue
      const response = await ws.context.client.request(
        `${projectsPath(ws.workspaceId, workbench)}/${ws.projects[other].id}`,
        { cookie: ws.account.cookie },
      )
      assertProjectForbidden(response, [ws.projects[other].name, ws.projects[other].id, ws.namespaces[other]])
    }
  }
  const token = signActorToken({
    manifest: env.context.manifest,
    runtimeSecrets: env.context.runtimeSecrets,
    actor: 'primary',
    ownerNamespace: ws.namespaces.ic,
    actorId: 'qa-shared-cross-scope',
    scope: [...new Set([...env.context.manifest.identity.primary.requiredScopes, 'storage.read'])].join(' '),
    ttlSeconds: 60,
  }).token
  const denied = await platformJson(
    `${env.urls.platformApi}/v1/storage/assets/${encodeURIComponent(ws.assets.cy.version.versionId)}/read-grants`,
    { method: 'POST', token, body: { purpose: 'preview' } },
  )
  assert.equal(denied.status, 403)
  assert.equal(platformErrorCode(denied.body), 'RESOURCE_ACCESS_DENIED')
}

export async function assertCloseAndRegrant(ws: RealWorkspace): Promise<void> {
  const closed = await ws.context.client.request(`/v1/workspaces/${ws.workspaceId}/entitlements/cy`, {
    method: 'DELETE',
    cookie: ws.account.cookie,
  })
  assert.equal(closed.status, 200)
  const denied = await requestReadGrant(
    ws.context,
    ws.groups.cy,
    ws.projects.cy,
    ws.assets.cy.asset.id,
    ws.assets.cy.version.versionId,
    'preview',
  )
  assertWorkbenchForbidden(denied, [ws.namespaces.cy, ws.projects.cy.id, ws.projects.cy.name])
  await assertReadableOriginal(ws, 'ic', ws.assets.ic)
  await assertReadableOriginal(ws, 'jm', ws.assets.jm)
  const freshNamespace = await grantEntitlement(ws.context, ws.account.cookie, ws.workspaceId, 'cy')
  assert.notEqual(freshNamespace, ws.namespaces.cy)
  const listed = await listProjects(ws.context, ws.account.cookie, ws.workspaceId, 'cy')
  assert.deepEqual(listed.projects, [])
  const oldProject = await ws.context.client.request(
    `${projectsPath(ws.workspaceId, 'cy')}/${ws.projects.cy.id}`,
    { cookie: ws.account.cookie },
  )
  assertProjectForbidden(oldProject, [ws.namespaces.cy, ws.projects.cy.id, ws.projects.cy.name])
}
