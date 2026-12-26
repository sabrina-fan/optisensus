import assert from 'node:assert/strict'
import {
  listProjectAssets,
  syntheticPng,
  uploadNewAsset,
  type AssetView,
  type UploadedAsset,
} from './assets-http-flow.mts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import { createCanvas, type CanvasProjectView } from './canvas-http-client.mts'
import { canvasFixtureDocument } from './canvas-http-fixture.mts'
import {
  assertManifestConsistent,
  createArchive,
  deliveryItemSpec,
  listArchives,
  type DeliveryArchiveView,
  type DeliveryItemSpec,
} from './delivery-http-flow.mts'
import { createClip, listClips } from './gallery-http-client.mts'
import { authorized } from './gallery-http-fixtures.mts'
import type { GalleryClipView } from './gallery-http-types.mts'
import { createTask, taskOf } from './jm-http-flow.mts'
import type { JmTaskTrashEntryView, JmTaskView } from './jm-http-types.mts'
import { recycleTaskBody } from './jm-016-recycle-scenario-support.mts'
import {
  createActiveAccount,
  createWorkspace,
  grantEntitlement,
  listProjects,
  listWorkbenches,
  projectsPath,
  type ActiveAccount,
  type PermissionContext,
} from './permissions-http-flow.mts'
import {
  createNamedProject,
  projectOf,
  type ProjectIdentity,
  type SyntheticGroup,
} from './projects-http-flow.mts'

export type Workbench = 'ic' | 'cy' | 'jm'

export const WORKBENCHES: readonly Workbench[] = ['ic', 'cy', 'jm']
export const SAME_NAME = '同名工程'
export const SAME_ASSET_NAME = '同名素材'

export type SharedWorkspace = {
  readonly ctx: PermissionContext
  readonly platform: AssetsPlatformStub
  readonly account: ActiveAccount
  readonly workspaceId: string
  readonly groups: Record<Workbench, SyntheticGroup>
  readonly namespaces: Record<Workbench, string>
  readonly projects: Record<Workbench, ProjectIdentity>
  readonly assets: Record<Workbench, UploadedAsset>
}

export type DeliveryCase = {
  readonly archive: DeliveryArchiveView
  readonly spec: DeliveryItemSpec
}

export type WorkbenchRecords = {
  readonly canvas: CanvasProjectView
  readonly clip: GalleryClipView
  readonly task: JmTaskView
}

export type WorkbenchSnapshot = {
  readonly project: ProjectIdentity
  readonly assets: {
    readonly id: string
    readonly name: string
    readonly status: string
    readonly versionCount: number
    readonly currentVersionId: string | null
  }[]
  readonly archives: {
    readonly id: string
    readonly status: string
    readonly manifestSha256: string | null
    readonly itemCount: number
  }[]
}

export function groupOf(ws: SharedWorkspace, workbench: Workbench): SyntheticGroup {
  return ws.groups[workbench]
}

export function projectPath(ws: SharedWorkspace, workbench: Workbench): string {
  return `${projectsPath(ws.workspaceId, workbench)}/${ws.projects[workbench].id}`
}

export async function prepareSharedWorkspace(
  ctx: PermissionContext,
  platform: AssetsPlatformStub,
  label: string,
  projectName = SAME_NAME,
): Promise<SharedWorkspace> {
  const account = await createActiveAccount(ctx, `qa-shared-${label}@example.test`, `QA-SHARED ${label}`)
  const workspaceId = await createWorkspace(ctx, `QA-SHARED ${label} 空间`, account.email)
  const namespaces = {} as Record<Workbench, string>
  const groups = {} as Record<Workbench, SyntheticGroup>
  const projects = {} as Record<Workbench, ProjectIdentity>
  const assets = {} as Record<Workbench, UploadedAsset>
  for (const [index, workbench] of WORKBENCHES.entries()) {
    const namespace = await grantEntitlement(ctx, account.cookie, workspaceId, workbench)
    namespaces[workbench] = namespace
    const group: SyntheticGroup = { account, workspaceId, namespace, workbench }
    groups[workbench] = group
    projects[workbench] = await createNamedProject(ctx, group, projectName)
    assets[workbench] = await uploadNewAsset(ctx, group, projects[workbench], {
      fileName: 'same-name.png',
      bytes: syntheticPng(51 + index),
      name: SAME_ASSET_NAME,
      category: 'image',
      purpose: 'reference',
    })
  }
  assert.equal(new Set(Object.values(projects).map((project) => project.id)).size, 3)
  assert.equal(new Set(Object.values(namespaces)).size, 3)
  return { ctx, platform, account, workspaceId, groups, namespaces, projects, assets }
}

export async function createSameNameDeliveries(
  ws: SharedWorkspace,
): Promise<Record<Workbench, DeliveryCase>> {
  const cases = {} as Record<Workbench, DeliveryCase>
  const kinds = { ic: 'scene', cy: 'project', jm: 'draft' } as const
  for (const [index, workbench] of WORKBENCHES.entries()) {
    const spec = deliveryItemSpec(
      'same-export',
      kinds[workbench],
      70 + index,
      'application/json',
      '同名导出.json',
    )
    const archive = await createArchive(ws.ctx, ws.groups[workbench], ws.projects[workbench], [spec], {
      archiveDate: '2026-12-25',
    })
    assert.equal(archive.status, 'complete')
    assert.equal(archive.workbench, workbench)
    assert.equal(archive.projectId, ws.projects[workbench].id)
    assertManifestConsistent(archive)
    assert.ok(archive.items[0]?.versionId)
    assert.ok(
      ws.platform
        .activeHolds(archive.items[0]!.versionId!)
        .includes(`delivery:${archive.id}:${archive.items[0]!.id}`),
    )
    cases[workbench] = { archive, spec }
  }
  assert.equal(new Set(Object.values(cases).map((entry) => entry.archive.id)).size, 3)
  return cases
}

export async function createWorkbenchRecords(ws: SharedWorkspace): Promise<WorkbenchRecords> {
  const canvas = await createCanvas(ws.ctx, ws.groups.ic, {
    name: '同名画布',
    document: canvasFixtureDocument(),
  })
  const clip = await createClip(ws.ctx, ws.groups.cy, ws.projects.cy.id, {
    title: '同名成片',
    version: 1,
    authorization: authorized('LIC-QA-SHARED'),
  })
  assert.equal(clip.status, 'ready')
  assert.equal(clip.referenceAllowed, true)
  const task = taskOf(
    await createTask(ws.ctx, ws.groups.jm, ws.projects.jm.id, recycleTaskBody('同名任务')),
    201,
  )
  return { canvas, clip, task }
}

export async function readProject(ws: SharedWorkspace, workbench: Workbench): Promise<ProjectIdentity> {
  const response = await ws.ctx.client.request(projectPath(ws, workbench), {
    cookie: ws.account.cookie,
  })
  return projectOf(response)
}

export async function renameProject(
  ws: SharedWorkspace,
  workbench: Workbench,
  name: string,
): Promise<ProjectIdentity> {
  const response = await ws.ctx.client.request(projectPath(ws, workbench), {
    method: 'PATCH',
    cookie: ws.account.cookie,
    body: { name },
  })
  return projectOf(response)
}

export async function renameAsset(
  ws: SharedWorkspace,
  workbench: Workbench,
  name: string,
): Promise<AssetView> {
  const assetId = ws.assets[workbench].asset.id
  const response = await ws.ctx.client.request(
    `/v1/workbench/workspaces/${ws.workspaceId}/workbenches/${workbench}/projects/${ws.projects[workbench].id}/assets/${assetId}`,
    { method: 'PATCH', cookie: ws.account.cookie, body: { name } },
  )
  assert.equal(response.status, 200, response.text)
  const body = response.body as { status?: string; asset?: AssetView }
  assert.equal(body.status, 'ok')
  assert.ok(body.asset)
  return body.asset
}

export async function listAssetViews(ws: SharedWorkspace, workbench: Workbench): Promise<AssetView[]> {
  const response = await listProjectAssets(ws.ctx, ws.groups[workbench], ws.projects[workbench])
  assert.equal(response.status, 200, response.text)
  return (response.body as { assets: AssetView[] }).assets
}

export async function listArchivesOf(
  ws: SharedWorkspace,
  workbench: Workbench,
): Promise<WorkbenchSnapshot['archives']> {
  const response = await listArchives(ws.ctx, ws.groups[workbench], ws.projects[workbench])
  assert.equal(response.status, 200, response.text)
  const body = response.body as {
    archives: { id: string; status: string; manifestSha256: string | null; itemCount: number }[]
  }
  return body.archives.map((entry) => ({
    id: entry.id,
    status: entry.status,
    manifestSha256: entry.manifestSha256,
    itemCount: entry.itemCount,
  }))
}

export async function snapshotOf(ws: SharedWorkspace, workbench: Workbench): Promise<WorkbenchSnapshot> {
  const project = await readProject(ws, workbench)
  const assetViews = await listAssetViews(ws, workbench)
  const archives = await listArchivesOf(ws, workbench)
  return {
    project,
    assets: assetViews.map((asset) => ({
      id: asset.id,
      name: asset.name,
      status: asset.status,
      versionCount: asset.versionCount,
      currentVersionId: asset.currentVersion?.versionId ?? null,
    })),
    archives,
  }
}

export async function assertOtherSnapshots(
  ws: SharedWorkspace,
  snapshots: Record<Workbench, WorkbenchSnapshot>,
  except: Workbench,
): Promise<void> {
  for (const workbench of WORKBENCHES) {
    if (workbench === except) continue
    assert.deepEqual(await snapshotOf(ws, workbench), snapshots[workbench])
  }
}

export function assertAssetViewRenamed(actual: AssetView, before: AssetView, name: string): void {
  assert.equal(actual.id, before.id)
  assert.equal(actual.projectId, before.projectId)
  assert.equal(actual.name, name)
  assert.equal(actual.category, before.category)
  assert.equal(actual.purpose, before.purpose)
  assert.equal(actual.status, 'active')
  assert.equal(actual.versionCount, before.versionCount)
  assert.equal(actual.currentVersion?.versionId, before.currentVersion?.versionId)
}

export async function listRecordsOf(ws: SharedWorkspace): Promise<{
  canvases: string[]
  clips: GalleryClipView[]
  tasks: string[]
  trash: JmTaskTrashEntryView[]
}> {
  const canvasesResponse = await ws.ctx.client.request(
    `/v1/workbench/workspaces/${ws.workspaceId}/workbenches/ic/canvases`,
    { cookie: ws.account.cookie },
  )
  assert.equal(canvasesResponse.status, 200, canvasesResponse.text)
  const canvases = (canvasesResponse.body as { canvases: { id: string }[] }).canvases.map((entry) => entry.id)
  const clips = await listClips(ws.ctx, ws.groups.cy, ws.projects.cy.id)
  const tasksResponse = await ws.ctx.client.request(
    `/v1/workbench/workspaces/${ws.workspaceId}/workbenches/jm/projects/${ws.projects.jm.id}/jm/tasks`,
    { cookie: ws.account.cookie },
  )
  assert.equal(tasksResponse.status, 200, tasksResponse.text)
  const tasks = (tasksResponse.body as { tasks: { id: string }[] }).tasks.map((entry) => entry.id)
  const trashResponse = await ws.ctx.client.request(
    `/v1/workbench/workspaces/${ws.workspaceId}/workbenches/jm/projects/${ws.projects.jm.id}/jm/tasks/trash`,
    { cookie: ws.account.cookie },
  )
  assert.equal(trashResponse.status, 200, trashResponse.text)
  return {
    canvases,
    clips,
    tasks,
    trash: (trashResponse.body as { tasks: JmTaskTrashEntryView[] }).tasks,
  }
}

export async function listProjectsOf(ws: SharedWorkspace, workbench: Workbench): Promise<string[]> {
  const listing = await listProjects(ws.ctx, ws.account.cookie, ws.workspaceId, workbench)
  return listing.projects.map((entry) => entry.name).sort()
}

export async function visibleWorkbenches(ws: SharedWorkspace): Promise<string[]> {
  const listed = await listWorkbenches(ws.ctx, ws.account.cookie)
  const workspace = listed.find((entry) => entry.id === ws.workspaceId)
  if (!workspace) return []
  return workspace.workbenches.map((entry) => entry.workbench).sort()
}
