import assert from 'node:assert/strict'
import { fetchGrant, issueDownloadGrant, sha256Hex } from './delivery-http-flow.mts'
import { assertProjectForbidden, listProjects, projectsPath } from './permissions-http-flow.mts'
import {
  assertAssetViewRenamed,
  assertOtherSnapshots,
  listArchivesOf,
  listProjectsOf,
  readProject,
  renameAsset,
  renameProject,
  snapshotOf,
  visibleWorkbenches,
  type DeliveryCase,
  type SharedWorkspace,
  type Workbench,
  type WorkbenchSnapshot,
} from './qa-shared-shared-setup.mts'

export type SnapshotMap = Record<Workbench, WorkbenchSnapshot>

export async function snapshotsOf(ws: SharedWorkspace): Promise<SnapshotMap> {
  return {
    ic: await snapshotOf(ws, 'ic'),
    cy: await snapshotOf(ws, 'cy'),
    jm: await snapshotOf(ws, 'jm'),
  }
}

export async function verifyInitialSameName(ws: SharedWorkspace, projectName: string): Promise<SnapshotMap> {
  const snapshots = await snapshotsOf(ws)
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    const snapshot = snapshots[workbench]
    assert.equal(snapshot.project.id, ws.projects[workbench].id)
    assert.equal(snapshot.project.name, projectName)
    assert.equal(snapshot.project.version, 1)
    assert.equal(snapshot.assets.length, 1)
    assert.equal(snapshot.assets[0]?.name, '同名素材')
    assert.equal(snapshot.assets[0]?.versionCount, 1)
    assert.deepEqual(await listProjectsOf(ws, workbench), [projectName])
    const rows = await listProjects(ws.ctx, ws.account.cookie, ws.workspaceId, workbench)
    assert.equal(rows.projects.length, 1)
  }
  assert.deepEqual(await visibleWorkbenches(ws), ['cy', 'ic', 'jm'])
  return snapshots
}

export async function verifySameNameExports(
  ws: SharedWorkspace,
  deliveries: Record<Workbench, DeliveryCase>,
): Promise<void> {
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    const { archive, spec } = deliveries[workbench]
    assert.equal(archive.manifest?.projectId, ws.projects[workbench].id)
    assert.equal(archive.manifest?.workbench, workbench)
    const item = archive.items[0]
    assert.ok(item)
    assert.equal(item.fileName, '同名导出.json')
    const { grant } = await issueDownloadGrant(
      ws.ctx,
      ws.groups[workbench],
      ws.projects[workbench],
      archive.id,
      item.id,
    )
    const downloaded = await fetchGrant(grant)
    assert.equal(downloaded.status, 200)
    assert.equal(sha256Hex(downloaded.bytes), item.sha256)
    assert.deepEqual(downloaded.bytes, spec.bytes)
    assert.deepEqual(await listArchivesOf(ws, workbench), [
      {
        id: archive.id,
        status: 'complete',
        manifestSha256: archive.manifestSha256,
        itemCount: 1,
      },
    ])
  }
  const ids = new Set(['ic', 'cy', 'jm'].map((wb) => deliveries[wb as Workbench].archive.id))
  assert.equal(ids.size, 3)
  const digests = new Set(['ic', 'cy', 'jm'].map((wb) => sha256Hex(deliveries[wb as Workbench].spec.bytes)))
  assert.equal(digests.size, 3)
}

export async function verifyProjectRenames(
  ws: SharedWorkspace,
  snapshots: SnapshotMap,
): Promise<SnapshotMap> {
  const next = { ...snapshots }
  const names = { ic: 'IC 改名工程', cy: 'CY 改名工程', jm: 'JM 改名工程' }
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    const before = next[workbench]
    const renamed = await renameProject(ws, workbench, names[workbench])
    assert.equal(renamed.id, before.project.id)
    assert.equal(renamed.name, names[workbench])
    assert.equal(renamed.version, before.project.version + 1)
    assert.equal((await readProject(ws, workbench)).name, names[workbench])
    await assertOtherSnapshots(ws, next, workbench)
    const after = await snapshotOf(ws, workbench)
    assert.deepEqual(after.assets, before.assets)
    assert.deepEqual(after.archives, before.archives)
    assert.equal(after.project.name, names[workbench])
    assert.deepEqual(await listProjectsOf(ws, workbench), [names[workbench]])
    next[workbench] = after
  }
  return next
}

export async function verifyAssetRenames(ws: SharedWorkspace, snapshots: SnapshotMap): Promise<SnapshotMap> {
  const next = { ...snapshots }
  const names = { ic: 'IC 改名素材', cy: 'CY 改名素材', jm: 'JM 改名素材' }
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    const before = next[workbench]
    const renamed = await renameAsset(ws, workbench, names[workbench])
    assertAssetViewRenamed(renamed, ws.assets[workbench].asset, names[workbench])
    await assertOtherSnapshots(ws, next, workbench)
    const after = await snapshotOf(ws, workbench)
    assert.deepEqual(after.project, before.project)
    assert.deepEqual(after.archives, before.archives)
    assert.equal(after.assets.length, 1)
    assert.equal(after.assets[0]?.id, ws.assets[workbench].asset.id)
    assert.equal(after.assets[0]?.name, names[workbench])
    assert.equal(after.assets[0]?.currentVersionId, before.assets[0]?.currentVersionId)
    next[workbench] = after
  }
  return next
}

export async function verifyCrossWorkbenchProjectsDenied(ws: SharedWorkspace): Promise<void> {
  for (const workbench of ['ic', 'cy', 'jm'] as const) {
    for (const other of ['ic', 'cy', 'jm'] as const) {
      if (other === workbench) continue
      const target = ws.projects[other]
      const response = await ws.ctx.client.request(
        `${projectsPath(ws.workspaceId, workbench)}/${target.id}`,
        { cookie: ws.account.cookie },
      )
      assertProjectForbidden(response, [target.name, target.id, ws.namespaces[other]])
    }
  }
}
