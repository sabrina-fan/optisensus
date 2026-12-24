import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import type { CanvasDocument, CanvasExportPackage } from '../src/canvas/index.ts'
import type { FlowContext } from './support/identity-http-fixtures.mts'
import type { SyntheticGroup } from './support/projects-http-flow.mts'
import { createActiveAccount, createWorkspace, grantEntitlement } from './support/permissions-http-flow.mts'
import { startCanvasApiHarness, type CanvasApiHarness } from './support/canvas-http-setup.mts'
import {
  assertCanvasFailure,
  canvasPath,
  createCanvas,
  exportCanvasPackage,
  importCanvasPackage,
  openCanvas,
  saveCanvasDocument,
  type CanvasProjectView,
} from './support/canvas-http-client.mts'
import { cameraPanoramaDocument, panoramaMediaDigests } from './support/canvas-camera-panorama-fixture.mts'

let harness: CanvasApiHarness
let ctx: FlowContext

async function createGroup(context: FlowContext, label: string): Promise<SyntheticGroup> {
  const account = await createActiveAccount(context, `ic004-${label}@example.test`, `IC004 ${label}`)
  const workspaceId = await createWorkspace(context, `IC-004 ${label} 空间`, account.email)
  const namespace = await grantEntitlement(context, account.cookie, workspaceId, 'ic')
  return { account, workspaceId, namespace, workbench: 'ic' }
}

function editedDocument(): CanvasDocument {
  const doc = cameraPanoramaDocument()
  const panorama = doc.nodes.find((node) => node.id === 'panorama-1')!
  panorama.metadata.panoramaView = { yaw: -120, pitch: 25, fov: 38 }
  panorama.metadata.cameraControl = {
    enabled: true,
    camera: 'arri_alexa_mini_lf',
    lens: 'cooke_s7i',
    focalLength: 85,
    aperture: 8,
  }
  return doc
}

async function expectInvalidSave(
  context: FlowContext,
  group: SyntheticGroup,
  canvas: CanvasProjectView,
  document: unknown,
): Promise<void> {
  const response = await context.client.request(`${canvasPath(group, canvas.id)}/document`, {
    method: 'PUT',
    cookie: group.account.cookie,
    body: { expectedVersion: canvas.version, document },
  })
  assertCanvasFailure(response, 400, 'INVALID_CANVAS_DOCUMENT', [canvas.name, canvas.id])
}

function invalidDocuments(): unknown[] {
  const base = editedDocument()
  const cases: unknown[] = []
  cases.push({
    ...base,
    nodes: base.nodes.map((node) =>
      node.id === 'panorama-1'
        ? { ...node, metadata: { ...node.metadata, panoramaView: { yaw: 181, pitch: 0, fov: 60 } } }
        : node,
    ),
  })
  cases.push({
    ...base,
    nodes: base.nodes.map((node) =>
      node.id === 'panorama-1'
        ? { ...node, metadata: { ...node.metadata, panoramaView: { yaw: 20, pitch: 0, fov: 20 } } }
        : node,
    ),
  })
  cases.push({
    ...base,
    nodes: base.nodes.map((node) =>
      node.id === 'panorama-1'
        ? {
            ...node,
            metadata: {
              ...node.metadata,
              cameraControl: {
                enabled: true,
                camera: 'arri_alexa_mini_lf',
                lens: 'cooke_s7i',
                focalLength: 85,
                aperture: 3.5,
              },
            },
          }
        : node,
    ),
  })
  cases.push({
    ...base,
    nodes: base.nodes.map((node) =>
      node.id === 'panorama-1'
        ? { ...node, metadata: { ...node.metadata, panoramaProjection: 'cylindrical' } }
        : node,
    ),
  })
  cases.push({
    ...base,
    nodes: base.nodes.map((node) =>
      node.id === 'image-1'
        ? { ...node, metadata: { ...node.metadata, panoramaView: { yaw: 0, pitch: 0, fov: 60 } } }
        : node,
    ),
  })
  return cases
}

type CanvasImportResult = CanvasProjectView[]

function assertEditedSaved(saved: CanvasProjectView): void {
  assert.equal(saved.version, 2)
  const panorama = saved.document.nodes.find((node) => node.id === 'panorama-1')
  assert.deepEqual(panorama?.metadata.panoramaView, { yaw: -120, pitch: 25, fov: 38 })
  assert.deepEqual(panorama?.metadata.cameraControl, {
    enabled: true,
    camera: 'arri_alexa_mini_lf',
    lens: 'cooke_s7i',
    focalLength: 85,
    aperture: 8,
  })
  assert.equal(panorama?.metadata.storageKey, 'image:grid')
}

function assertRestored(reopened: CanvasProjectView): void {
  const panorama = reopened.document.nodes.find((node) => node.id === 'panorama-1')
  assert.deepEqual(panorama?.metadata.panoramaView, { yaw: -120, pitch: 25, fov: 38 })
}

function assertExportedPackage(exported: CanvasExportPackage): void {
  const item = exported.projects[0]
  assert.equal(item?.files.length, 2)
  assert.deepEqual(
    item?.files.map((entry) => entry.sha256),
    [panoramaMediaDigests['image:grid'], panoramaMediaDigests['image:still']],
  )
}

function assertImportedDocument(imported: CanvasImportResult, saved: CanvasProjectView): void {
  assert.equal(imported.length, 1)
  assert.deepEqual(imported[0]?.document, saved.document)
  const importedPanorama = imported[0]?.document.nodes.find((node) => node.id === 'panorama-1')
  const savedPanorama = saved.document.nodes.find((node) => node.id === 'panorama-1')
  assert.equal(importedPanorama?.metadata.storageKey, 'image:grid')
  assert.deepEqual(importedPanorama?.metadata.panoramaView, { yaw: -120, pitch: 25, fov: 38 })
  assert.deepEqual(importedPanorama?.metadata.cameraControl, savedPanorama?.metadata.cameraControl)
}

async function expectBadPackageRejected(
  context: FlowContext,
  importGroup: SyntheticGroup,
  exported: CanvasExportPackage,
  imported: CanvasImportResult,
): Promise<void> {
  const badPackage = JSON.parse(JSON.stringify(exported)) as {
    projects: { project: { nodes: { id: string; metadata: Record<string, unknown> }[] } }[]
  }
  badPackage.projects[0]!.project.nodes[0]!.metadata.panoramaView = {
    yaw: 0,
    pitch: 120,
    fov: 60,
  }
  const rejected = await context.client.request(
    `/v1/workbench/workspaces/${importGroup.workspaceId}/workbenches/ic/canvases/import`,
    { method: 'POST', cookie: importGroup.account.cookie, body: { package: badPackage } },
  )
  assertCanvasFailure(rejected, 400, 'INVALID_CANVAS_PACKAGE')
  assert.equal((await openCanvas(context, importGroup, imported[0]!.id)).version, 1)
}

test('IC-004 HTTP 保存视角与镜头参数，非法参数不破坏旧记录，重启后恢复并可导出回读', async () => {
  const group = await createGroup(ctx, 'roundtrip')
  const canvas = await createCanvas(ctx, group, {
    name: 'IC-004 摄像机与全景视角',
    document: cameraPanoramaDocument(),
  })
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), canvas)

  const saved = await saveCanvasDocument(ctx, group, {
    canvasId: canvas.id,
    expectedVersion: canvas.version,
    document: editedDocument(),
  })
  assertEditedSaved(saved)
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), saved)

  for (const invalid of invalidDocuments()) {
    await expectInvalidSave(ctx, group, saved, invalid)
  }
  assert.deepEqual(await openCanvas(ctx, group, canvas.id), saved)

  ctx = await harness.restart()
  const reopened = await openCanvas(ctx, group, canvas.id)
  assert.deepEqual(reopened, saved)
  assertRestored(reopened)

  const exported = await exportCanvasPackage(ctx, group, { projectIds: [canvas.id] })
  assertExportedPackage(exported)
  const importGroup = await createGroup(ctx, 'import')
  const packageJson = JSON.parse(JSON.stringify(exported)) as unknown
  const imported = await importCanvasPackage(ctx, importGroup, { package: packageJson })
  assertImportedDocument(imported, saved)
  assert.deepEqual(await openCanvas(ctx, importGroup, imported[0]!.id), imported[0])
  await expectBadPackageRejected(ctx, importGroup, exported, imported)
})

before(async () => {
  harness = await startCanvasApiHarness()
  ctx = harness.ctx
})

after(async () => {
  await harness.stop()
})
