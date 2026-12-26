import assert from 'node:assert/strict'
import {
  assetsPath,
  readGrantBytes,
  requestReadGrant,
  syntheticPng,
  uploadNewAsset,
} from './assets-http-flow.mts'
import {
  createArchive,
  deliveryItemSpec,
  fetchGrant,
  issueDownloadGrant,
  listArchives,
} from './delivery-http-flow.mts'
import { listCanvases } from './canvas-http-client.mts'
import { listTasks } from './jm-http-flow.mts'
import {
  assertProjectForbidden,
  assertWorkbenchForbidden,
  grantEntitlement,
  listProjects,
  projectsPath,
} from './permissions-http-flow.mts'
import { createNamedProject } from './projects-http-flow.mts'
import {
  assertOtherSnapshots,
  listAssetViews,
  listProjectsOf,
  listRecordsOf,
  readProject,
  renameProject,
  snapshotOf,
  visibleWorkbenches,
  type DeliveryCase,
  type SharedWorkspace,
  type Workbench,
  type WorkbenchSnapshot,
} from './qa-shared-shared-setup.mts'

type HoldRecord = Record<Workbench, { asset: string[]; delivery: string[] }>
type DeliveryMap = Record<Workbench, DeliveryCase>

function holdsRecord(ws: SharedWorkspace, deliveries: DeliveryMap): HoldRecord {
  const record = {} as HoldRecord
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    const assetVersionId = ws.assets[workbench].version.versionId
    const archive = deliveries[workbench].archive
    const item = archive.items[0]!
    assert.ok(item.versionId)
    record[workbench] = {
      asset: ws.platform.activeHolds(assetVersionId).slice().sort(),
      delivery: ws.platform.activeHolds(item.versionId).slice().sort(),
    }
    assert.equal(record[workbench].asset.length, 2)
    assert.ok(record[workbench].asset.some((holder) => holder.startsWith('asset:')))
    assert.ok(record[workbench].asset.some((holder) => holder.startsWith('ref:')))
    assert.ok(record[workbench].delivery.includes(`delivery:${archive.id}:${item.id}`))
  }
  return record
}

function assertHoldsRetained(ws: SharedWorkspace, deliveries: DeliveryMap, expected: HoldRecord): void {
  assert.deepEqual(holdsRecord(ws, deliveries), expected)
}

async function closeWorkbench(ws: SharedWorkspace, workbench: Workbench): Promise<void> {
  const response = await ws.ctx.client.request(`/v1/workspaces/${ws.workspaceId}/entitlements/${workbench}`, {
    method: 'DELETE',
    cookie: ws.account.cookie,
  })
  assert.equal(response.status, 200, response.text)
  assert.deepEqual(response.body, { status: 'ok' })
}

async function assertWorkbenchClosed(ws: SharedWorkspace, workbench: Workbench): Promise<void> {
  const forbidden = [
    ws.namespaces[workbench],
    ws.workspaceId,
    ws.account.userId,
    ws.projects[workbench].id,
    ws.projects[workbench].name,
  ]
  const project = await ws.ctx.client.request(
    `${projectsPath(ws.workspaceId, workbench)}/${ws.projects[workbench].id}`,
    { cookie: ws.account.cookie },
  )
  assertWorkbenchForbidden(project, forbidden)
  const assets = await ws.ctx.client.request(assetsPath(ws.groups[workbench], ws.projects[workbench].id), {
    cookie: ws.account.cookie,
  })
  assertWorkbenchForbidden(assets, forbidden)
  const deliveries = await listArchives(ws.ctx, ws.groups[workbench], ws.projects[workbench])
  assertWorkbenchForbidden(deliveries, forbidden)
}

async function assertWorkbenchCoreReadable(ws: SharedWorkspace, workbench: Workbench): Promise<void> {
  const project = await readProject(ws, workbench)
  assert.equal(project.id, ws.projects[workbench].id)
  const assets = await listAssetViews(ws, workbench)
  assert.ok(assets.some((asset) => asset.id === ws.assets[workbench].asset.id))
  const grantResponse = await requestReadGrant(
    ws.ctx,
    ws.groups[workbench],
    ws.projects[workbench],
    ws.assets[workbench].asset.id,
    ws.assets[workbench].version.versionId,
  )
  const read = await readGrantBytes(grantResponse)
  assert.equal(read.status, 200)
  assert.deepEqual(read.bytes, ws.assets[workbench].bytes)
}

async function assertJmActivityAfterClosures(
  ws: SharedWorkspace,
  deliveries: DeliveryMap,
  before: WorkbenchSnapshot,
): Promise<WorkbenchSnapshot> {
  const renamed = await renameProject(ws, 'jm', 'JM 回退后工程')
  assert.equal(renamed.version, before.project.version + 1)
  const asset = await uploadNewAsset(ws.ctx, ws.groups.jm, ws.projects.jm, {
    fileName: 'jm-rollback.png',
    bytes: syntheticPng(71),
    name: 'JM 回退后素材',
    category: 'image',
    purpose: 'reference',
  })
  const spec = deliveryItemSpec('rollback-export', 'draft', 81, 'application/json', '回退后导出.json')
  const archive = await createArchive(ws.ctx, ws.groups.jm, ws.projects.jm, [spec], {
    archiveDate: '2026-12-25',
  })
  assert.equal(archive.status, 'complete')
  assert.equal(archive.workbench, 'jm')
  assert.ok(ws.platform.activeHolds(asset.version.versionId).includes(`asset:${asset.asset.id}`))
  const jmDelivery = deliveries.jm
  const item = jmDelivery.archive.items[0]!
  const { grant } = await issueDownloadGrant(
    ws.ctx,
    ws.groups.jm,
    ws.projects.jm,
    jmDelivery.archive.id,
    item.id,
  )
  const downloaded = await fetchGrant(grant)
  assert.equal(downloaded.status, 200)
  assert.deepEqual(downloaded.bytes, jmDelivery.spec.bytes)
  const after = await snapshotOf(ws, 'jm')
  assert.equal(after.project.name, 'JM 回退后工程')
  assert.equal(after.assets.length, 2)
  assert.equal(after.archives.length, 2)
  assert.ok(after.assets.some((entry) => entry.id === asset.asset.id))
  return after
}

async function verifyRegrantIsolation(
  ws: SharedWorkspace,
  workbench: Workbench,
  oldNamespace: string,
  oldProjectName: string,
): Promise<string> {
  const fresh = await grantEntitlement(ws.ctx, ws.account.cookie, ws.workspaceId, workbench)
  assert.notEqual(fresh, oldNamespace)
  const listed = await listProjects(ws.ctx, ws.account.cookie, ws.workspaceId, workbench)
  assert.deepEqual(listed.projects, [])
  const oldProject = await ws.ctx.client.request(
    `${projectsPath(ws.workspaceId, workbench)}/${ws.projects[workbench].id}`,
    { cookie: ws.account.cookie },
  )
  assertProjectForbidden(oldProject, [oldNamespace, oldProjectName, ws.projects[workbench].id])
  const missing = await ws.ctx.client.request(
    `${projectsPath(ws.workspaceId, workbench)}/prj_missing_qa_shared`,
    { cookie: ws.account.cookie },
  )
  assert.deepEqual(oldProject.body, missing.body)
  assert.equal(oldProject.text, missing.text)
  const group = { ...ws.groups[workbench], namespace: fresh }
  const project = await createNamedProject(ws.ctx, group, `${workbench.toUpperCase()} 重新开通工程`)
  assert.equal(project.name, `${workbench.toUpperCase()} 重新开通工程`)
  assert.deepEqual(await listProjectsOf(ws, workbench), [`${workbench.toUpperCase()} 重新开通工程`])
  return fresh
}

type Snapshots = Record<Workbench, WorkbenchSnapshot>

async function closeCyThenIc(
  ws: SharedWorkspace,
  deliveries: DeliveryMap,
  initialSnapshots: Snapshots,
  initialHolds: HoldRecord,
): Promise<void> {
  await closeWorkbench(ws, 'cy')
  await assertWorkbenchClosed(ws, 'cy')
  assertHoldsRetained(ws, deliveries, initialHolds)
  assert.deepEqual(await visibleWorkbenches(ws), ['ic', 'jm'])
  await assertWorkbenchCoreReadable(ws, 'ic')
  await assertWorkbenchCoreReadable(ws, 'jm')
  await assertOtherSnapshots(ws, initialSnapshots, 'cy')
  await closeWorkbench(ws, 'ic')
  await assertWorkbenchClosed(ws, 'ic')
  assertHoldsRetained(ws, deliveries, initialHolds)
  assert.deepEqual(await visibleWorkbenches(ws), ['jm'])
  await assertWorkbenchCoreReadable(ws, 'jm')
}

export async function verifyWorkbenchClosureScenario(
  ws: SharedWorkspace,
  deliveries: DeliveryMap,
  beforeRecords: Awaited<ReturnType<typeof listRecordsOf>>,
): Promise<Record<string, unknown>> {
  const initialSnapshots = {
    ic: await snapshotOf(ws, 'ic'),
    cy: await snapshotOf(ws, 'cy'),
    jm: await snapshotOf(ws, 'jm'),
  }
  const initialHolds = holdsRecord(ws, deliveries)
  await closeCyThenIc(ws, deliveries, initialSnapshots, initialHolds)
  const jmAfter = await assertJmActivityAfterClosures(ws, deliveries, initialSnapshots.jm)
  assert.equal(jmAfter.project.name, 'JM 回退后工程')
  const jmTasks = await listTasks(ws.ctx, ws.groups.jm, ws.projects.jm.id)
  assert.ok(
    (jmTasks.body as { tasks: { id: string }[] }).tasks.some((entry) => entry.id === beforeRecords.tasks[0]),
  )
  const cyNamespace = await verifyRegrantIsolation(
    ws,
    'cy',
    ws.namespaces.cy,
    initialSnapshots.cy.project.name,
  )
  assert.deepEqual(await snapshotOf(ws, 'jm'), jmAfter)
  assertHoldsRetained(ws, deliveries, initialHolds)
  const icNamespace = await verifyRegrantIsolation(
    ws,
    'ic',
    ws.namespaces.ic,
    initialSnapshots.ic.project.name,
  )
  const newIcGroup = { ...ws.groups.ic, namespace: icNamespace }
  assert.deepEqual(await listCanvases(ws.ctx, newIcGroup), [])
  assert.deepEqual(await snapshotOf(ws, 'jm'), jmAfter)
  assertHoldsRetained(ws, deliveries, initialHolds)
  assert.deepEqual(await visibleWorkbenches(ws), ['cy', 'ic', 'jm'])
  return {
    closeOrder: ['cy', 'ic'],
    remaining: 'jm',
    holdsRetained: true,
    regrantedNamespacesDistinct: cyNamespace !== ws.namespaces.cy && icNamespace !== ws.namespaces.ic,
    jmProjectAfterRollback: jmAfter.project.name,
    jmAssetsAfterRollback: jmAfter.assets.length,
    jmArchivesAfterRollback: jmAfter.archives.length,
  }
}
