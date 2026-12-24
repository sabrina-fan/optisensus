import assert from 'node:assert/strict'
import type { CanvasExportPackage } from '../../src/canvas/index.ts'
import type { PermissionContext } from './permissions-http-flow.mts'
import type { SyntheticGroup } from './projects-http-flow.mts'
import {
  assertCanvasFailure,
  canvasesPath,
  copyCanvas,
  createCanvas,
  deleteCanvas,
  exportCanvasPackage,
  importCanvasPackage,
  listCanvases,
  openCanvas,
  renameCanvas,
  type CanvasProjectView as CanvasView,
} from './canvas-http-client.mts'
import { canvasFixtureDocument, canvasLegacyPackage, canvasMediaDigests } from './canvas-http-fixture.mts'

function sortedIds(canvases: { id: string }[]): string[] {
  return canvases.map((item) => item.id).sort()
}

function secondDocument(): ReturnType<typeof canvasFixtureDocument> {
  const document = canvasFixtureDocument()
  document.nodes[0]!.title = '第二份内容'
  document.viewport.k = 0.75
  return document
}

export async function verifySameNameIndependent(
  ctx: PermissionContext,
  group: SyntheticGroup,
): Promise<void> {
  const first = await createCanvas(ctx, group, {
    name: '同名画布',
    document: canvasFixtureDocument(),
  })
  const second = await createCanvas(ctx, group, {
    name: '同名画布',
    document: secondDocument(),
  })
  assert.notEqual(first.id, second.id)
  assert.deepEqual(sortedIds(await listCanvases(ctx, group)), [first.id, second.id].sort())
  assert.deepEqual((await openCanvas(ctx, group, first.id)).document, canvasFixtureDocument())
  assert.deepEqual((await openCanvas(ctx, group, second.id)).document, secondDocument())
  const copy = await copyCanvas(ctx, group, {
    canvasId: first.id,
    expectedVersion: 1,
    name: '同名画布',
  })
  assert.notEqual(copy.id, first.id)
  await deleteCanvas(ctx, group, { canvasId: copy.id, expectedVersion: 1 })
  assert.deepEqual(await openCanvas(ctx, group, first.id), first)
  assert.deepEqual(await openCanvas(ctx, group, second.id), second)
  assert.deepEqual(sortedIds(await listCanvases(ctx, group)), [first.id, second.id].sort())
}

function assertImportedDocument(canvas: CanvasView, withDigests = true): void {
  assert.equal(canvas.version, 1)
  assert.equal(canvas.name, '湖边走读 · 裁剪与分组')
  assert.equal(canvas.createdAt, '2026-12-23T04:51:06.541Z')
  assert.equal(canvas.document.nodes.length, 6)
  assert.equal(canvas.document.edges.length, 2)
  assert.equal(canvas.document.media.length, 4)
  assert.deepEqual(
    canvas.document.nodes.filter((node) => node.metadata.groupId === 'group-1').map((node) => node.id),
    ['video-1', 'text-1'],
  )
  if (withDigests) {
    assert.deepEqual(
      canvas.document.media.map((entry) => entry.sha256),
      ['1', '2', '3', '4'].map((digit) => digit.repeat(64)),
    )
  } else {
    assert.ok(canvas.document.media.every((entry) => entry.sha256 === undefined))
  }
  assert.deepEqual(canvas.document.nodes[0]!.ports, [
    { id: 'in', direction: 'input', mediaType: 'any' },
    { id: 'out', direction: 'output', mediaType: 'any' },
  ])
  assert.deepEqual([canvas.document.edges[0]!.fromPortId, canvas.document.edges[0]!.toPortId], ['out', 'in'])
  assert.equal(canvas.document.edges[1]!.referenceOrder, 0)
  assert.equal(canvas.document.chatSessions.length, 1)
  assert.equal(canvas.document.chatSessions[0]!.codexThreadId, undefined)
  assert.equal(canvas.document.chatSessions[0]!.codexServiceId, undefined)
  assert.equal(canvas.document.activeChatId, 'session-1')
  assert.equal(canvas.document.agentConfig?.mode, 'api')
  assert.equal(canvas.document.autoTitlePending, false)
  assert.deepEqual(canvas.document.sidePanel, { open: false, width: 312 })
  assert.deepEqual(canvas.document.agentPanel, { open: true, width: 420 })
}

function assertExportedPackage(exported: CanvasExportPackage, canvas: CanvasView): void {
  assert.equal(exported.app, 'infinite-canvas')
  assert.equal(exported.version, 3)
  assert.equal(exported.exportedAt, '2026-12-25T00:00:00.000Z')
  assert.equal(exported.projects.length, 1)
  const item = exported.projects[0]!
  assert.equal(item.project.title, canvas.name)
  assert.equal(item.project.nodes.length, 6)
  assert.equal(item.project.connections.length, 2)
  assert.equal(item.project.connections[0]!.fromPortId, 'out')
  assert.equal(item.project.connections[0]!.toPortId, 'in')
  assert.equal(item.project.connections[1]!.referenceOrder, 0)
  assert.equal(item.project.nodes[0]!.metadata.groupId, 'group-1')
  assert.equal(item.files.length, 4)
  assert.deepEqual(
    item.files.map((entry) => entry.sha256),
    canvas.document.media.map((entry) => entry.sha256),
  )
  assert.deepEqual(item.project.chatSessions, canvas.document.chatSessions)
  assert.equal(item.project.activeChatId, 'session-1')
  assert.deepEqual(item.project.agentConfig, canvas.document.agentConfig)
  assert.equal(item.project.autoTitlePending, false)
  assert.deepEqual(item.project.sidePanel, { open: false, width: 312 })
  assert.deepEqual(item.project.agentPanel, { open: true, width: 420 })
}

async function verifyReimport(
  ctx: PermissionContext,
  group: SyntheticGroup,
  original: CanvasView,
  exported: CanvasExportPackage,
): Promise<void> {
  const [reimported] = await importCanvasPackage(ctx, group, { package: exported })
  assert.ok(reimported)
  assert.notEqual(reimported.id, original.id)
  assert.equal(reimported.name, original.name)
  assert.deepEqual(reimported.document, original.document)
  const renamed = await renameCanvas(ctx, group, {
    canvasId: reimported.id,
    expectedVersion: 1,
    name: '再次导入改名',
  })
  assert.equal(renamed.version, 2)
  assert.deepEqual(await openCanvas(ctx, group, original.id), original)
  const all = await exportCanvasPackage(ctx, group)
  assert.deepEqual(
    all.projects.map((item) => item.project.title).sort(),
    [original.name, renamed.name].sort(),
  )
}

function brokenPackage(): Record<string, unknown> {
  const base = canvasLegacyPackage()
  const projects = base.projects as Record<string, unknown>[]
  return { ...base, projects: [projects[0]!, { project: { id: 'bad' }, files: [] }] }
}

async function verifyFailedImport(
  ctx: PermissionContext,
  group: SyntheticGroup,
  original: CanvasView,
): Promise<void> {
  const before = await listCanvases(ctx, group, { includeDeleted: true })
  const broken = await ctx.client.request(`${canvasesPath(group)}/import`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: { package: brokenPackage(), mediaDigests: canvasMediaDigests },
  })
  assertCanvasFailure(broken, 400, 'INVALID_CANVAS_PACKAGE', [original.name, original.id])
  const invalidDigests = await ctx.client.request(`${canvasesPath(group)}/import`, {
    method: 'POST',
    cookie: group.account.cookie,
    body: {
      package: canvasLegacyPackage(),
      mediaDigests: { ...canvasMediaDigests, 'video:one': 'bad-digest' },
    },
  })
  assertCanvasFailure(invalidDigests, 400, 'INVALID_CANVAS_PACKAGE', [original.name, original.id])
  assert.deepEqual(await listCanvases(ctx, group, { includeDeleted: true }), before)
  assert.deepEqual(await openCanvas(ctx, group, original.id), original)
}

async function verifyUndigestedOriginalPackage(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  const [imported] = await importCanvasPackage(ctx, group, {
    package: canvasLegacyPackage(),
  })
  assert.ok(imported)
  assertImportedDocument(imported, false)
  await deleteCanvas(ctx, group, { canvasId: imported.id, expectedVersion: 1 })
}

export async function verifyPackageRoundTrip(ctx: PermissionContext, group: SyntheticGroup): Promise<void> {
  await verifyUndigestedOriginalPackage(ctx, group)
  const [imported] = await importCanvasPackage(ctx, group, {
    package: canvasLegacyPackage(),
    mediaDigests: canvasMediaDigests,
  })
  assert.ok(imported)
  assert.notEqual(imported.id, 'legacy-doc')
  assertImportedDocument(imported)
  assert.deepEqual(await openCanvas(ctx, group, imported.id), imported)
  const exported = await exportCanvasPackage(ctx, group, {
    projectIds: [imported.id],
    exportedAt: '2026-12-25T00:00:00.000Z',
  })
  assertExportedPackage(exported, imported)
  await verifyReimport(ctx, group, imported, exported)
  await verifyFailedImport(ctx, group, imported)
}
