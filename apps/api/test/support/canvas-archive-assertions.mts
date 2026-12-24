import assert from 'node:assert/strict'
import { parseImportArchive } from '../../src/imports/index.ts'
import type { CanvasProjectView } from './canvas-http-client.mts'
import type { ArchiveReport } from './canvas-archive-http.mts'
import { canvasArchiveDigests, canvasArchiveMedia } from './canvas-archive-fixture.mts'

type RoundTripDocument = {
  nodes: { id: string; type: string; metadata: Record<string, unknown>; ports: unknown[] }[]
  edges: {
    id: string
    fromNodeId: string
    fromPortId: string
    toNodeId: string
    toPortId: string
    referenceOrder?: number
  }[]
  media: { storageKey: string; path: string; mimeType: string; bytes: number; sha256?: string }[]
  autoTitlePending: boolean
}

type RoundTripCanvas = { document: RoundTripDocument }

function assertMediaSummaries(canvas: RoundTripCanvas): void {
  assert.deepEqual(
    canvas.document.media.map((entry) => entry.storageKey),
    canvasArchiveMedia.map((entry) => entry.storageKey),
  )
  assert.deepEqual(
    canvas.document.media.map((entry) => entry.path),
    canvasArchiveMedia.map((entry) => entry.path),
  )
  assert.deepEqual(
    canvas.document.media.map((entry) => entry.bytes),
    canvasArchiveMedia.map((entry) => entry.bytes.length),
  )
  assert.deepEqual(
    canvas.document.media.map((entry) => entry.sha256),
    canvasArchiveMedia.map((entry) => canvasArchiveDigests[entry.storageKey]),
  )
}

export function assertRoundTripDocument(canvas: RoundTripCanvas): void {
  assert.equal(canvas.document.nodes.length, 6)
  assert.equal(canvas.document.edges.length, 2)
  assert.equal(canvas.document.media.length, 4)
  assert.equal(canvas.document.autoTitlePending, false)
  assert.deepEqual(
    canvas.document.nodes.filter((node) => node.metadata.groupId === 'group-1').map((node) => node.id),
    ['video-1', 'text-1'],
  )
  assertMediaSummaries(canvas)
  for (const node of canvas.document.nodes) {
    assert.deepEqual(node.ports, [
      { id: 'in', direction: 'input', mediaType: 'any' },
      { id: 'out', direction: 'output', mediaType: 'any' },
    ])
  }
  assert.deepEqual(
    canvas.document.edges.map((edge) => [
      edge.id,
      edge.fromNodeId,
      edge.fromPortId,
      edge.toNodeId,
      edge.toPortId,
    ]),
    [
      ['conn-1', 'video-1', 'out', 'audio-1', 'in'],
      ['conn-2', 'audio-2', 'out', 'audio-3', 'in'],
    ],
  )
  assert.equal(canvas.document.edges[1]!.referenceOrder, 0)
}

export function assertSnapshotOfExported(archive: Buffer): void {
  const parsed = parseImportArchive(archive, { workbench: 'ic', fileName: 'exported.zip' })
  assert.equal(parsed.report.ready, true, JSON.stringify(parsed.report.findings))
  assert.equal(parsed.format.kind, 'infinite-canvas')
  assert.equal(parsed.format.version, 3)
  assert.equal(parsed.projects.length, 1)
  const project = parsed.projects[0]!
  assert.deepEqual(
    project.archiveFiles?.map((file) => ({
      storageKey: file.storageKey,
      path: file.path,
      mimeType: file.mimeType,
      bytes: file.bytes,
      sha256: file.sha256,
    })),
    canvasArchiveMedia.map((entry) => ({
      storageKey: entry.storageKey,
      path: entry.path,
      mimeType: entry.mimeType,
      bytes: entry.bytes.length,
      sha256: canvasArchiveDigests[entry.storageKey],
    })),
  )
  assert.equal(project.references.length, 4)
  const snapshot = project.snapshot as Record<string, unknown>
  assert.equal((snapshot.nodes as unknown[]).length, 6)
  const connections = snapshot.connections as Record<string, unknown>[]
  assert.equal(connections.length, 2)
  assert.equal(connections[0]!.fromPortId, 'out')
  assert.equal(connections[0]!.toPortId, 'in')
  assert.equal(connections[1]!.referenceOrder, 0)
  assert.equal(project.media.length, 4)
  const actualDigests = project.media.map((media) => media.sha256 ?? '')
  const expectedDigests = canvasArchiveMedia.map((entry) => canvasArchiveDigests[entry.storageKey] ?? '')
  actualDigests.sort((left, right) => left.localeCompare(right))
  expectedDigests.sort((left, right) => left.localeCompare(right))
  assert.deepEqual(actualDigests, expectedDigests)
}

export function assertFirstImport(result: { canvases: CanvasProjectView[]; report: ArchiveReport }): void {
  assert.equal(result.canvases.length, 1)
  const canvas = result.canvases[0]!
  assert.equal(canvas.version, 1)
  assert.equal(canvas.name, '湖边走读 · 裁剪与分组')
  assert.equal(canvas.createdAt, '2026-12-23T04:51:06.541Z')
  assertRoundTripDocument(canvas)
  assert.deepEqual(canvas.document.chatSessions[0]?.codexThreadId, undefined)
  assert.deepEqual(canvas.document.chatSessions[0]?.codexServiceId, undefined)
  assert.deepEqual(canvas.document.sidePanel, { open: false, width: 312 })
  assert.deepEqual(canvas.document.agentPanel, { open: true, width: 420 })
  assert.equal(result.report.format.kind, 'infinite-canvas')
  assert.equal(result.report.format.version, 3)
  assert.equal(result.report.missingMedia.length, 0)
  assert.equal(result.report.digestMismatches.length, 0)
  assert.equal(result.report.damagedMembers.length, 0)
  assert.equal(result.report.projects[0]?.mediaCount, 4)
}
