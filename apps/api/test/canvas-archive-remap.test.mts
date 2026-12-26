import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import type { AssetStore } from '../src/asset-store.ts'
import { importCanvasArchive, type CanvasArchiveImportDeps } from '../src/canvas-archive-import.ts'
import { parseCanvasArchiveProjects } from '../src/canvas-archive-package.ts'
import { buildCanvasArchiveZip } from '../src/canvas-archive-zip.ts'
import { CanvasProjectStore } from '../src/canvas/projects.ts'
import type { CanvasJsonObject } from '../src/canvas/types.ts'
import { parseImportArchive } from '../src/imports/index.ts'
import type { PlatformCaller, PlatformUpload } from '../src/platform-assets.client.ts'

const scope = { workspaceId: 'ws-ic001b-remap', ownerNamespace: 'ns-ic001b-remap' }
const caller: PlatformCaller = { ownerNamespace: scope.ownerNamespace, actorId: 'user-ic001b' }
const videoBytes = Buffer.from('synthetic-remap-video')
const frameBytes = Buffer.from('synthetic-remap-frame')
const oldReference = {
  assetId: 'ast_old',
  referenceId: 'ref_old',
  versionId: 'ver_old',
  versionLinkId: 'alv_old',
}

type RegisterInput = Parameters<AssetStore['registerImportedAssets']>[0]
type UploadInput = Parameters<CanvasArchiveImportDeps['platform']['createUpload']>[1]

function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function sequentialIds(): (prefix: string) => string {
  const counts = new Map<string, number>()
  return (prefix) => {
    const next = (counts.get(prefix) ?? 0) + 1
    counts.set(prefix, next)
    return `${prefix}_${next}`
  }
}

function mediaNode(input: {
  id: string
  type: string
  storageKey: string
  mimeType: string
  metadata?: Record<string, unknown>
}): Record<string, unknown> {
  return {
    id: input.id,
    type: input.type,
    title: input.id,
    position: { x: 10, y: 20 },
    width: 320,
    height: 180,
    metadata: {
      storageKey: input.storageKey,
      mimeType: input.mimeType,
      status: 'success',
      ...input.metadata,
    },
  }
}

function manifest(): Record<string, unknown> {
  return {
    app: 'infinite-canvas',
    version: 3,
    exportedAt: '2026-12-24T00:00:00.000Z',
    projects: [
      {
        project: {
          id: 'legacy-doc',
          title: '素材引用重映射',
          createdAt: '2026-12-23T04:51:06.541Z',
          updatedAt: '2026-12-23T04:55:05.536Z',
          viewport: { x: 0, y: 0, k: 1 },
          backgroundMode: 'lines',
          showImageInfo: false,
          nodes: [
            mediaNode({
              id: 'video-1',
              type: 'video',
              storageKey: 'video:clip',
              mimeType: 'video/mp4',
              metadata: { assetReference: oldReference, sourceAssetReference: oldReference },
            }),
            mediaNode({
              id: 'frame-1',
              type: 'image',
              storageKey: 'image:frame',
              mimeType: 'image/png',
              metadata: { sourceStorageKey: 'video:clip', assetReference: oldReference },
            }),
            {
              id: 'text-1',
              type: 'text',
              title: '无媒体引用',
              position: { x: 12, y: 24 },
              width: 200,
              height: 80,
              metadata: { content: '保持原引用', assetReference: oldReference },
            },
          ],
          connections: [{ id: 'edge-1', fromNodeId: 'video-1', toNodeId: 'frame-1', referenceOrder: 0 }],
        },
        files: [
          {
            storageKey: 'video:clip',
            path: 'projects/legacy/files/clip.mp4',
            mimeType: 'video/mp4',
            bytes: videoBytes.length,
          },
          {
            storageKey: 'image:frame',
            path: 'projects/legacy/files/frame.png',
            mimeType: 'image/png',
            bytes: frameBytes.length,
          },
        ],
      },
    ],
  }
}

function archive(): Buffer {
  return buildCanvasArchiveZip([
    { name: 'projects.json', data: Buffer.from(JSON.stringify(manifest()), 'utf8') },
    { name: 'projects/legacy/files/clip.mp4', data: videoBytes },
    { name: 'projects/legacy/files/frame.png', data: frameBytes },
  ])
}

function uploadResponse(uploadId: string, input: UploadInput): PlatformUpload {
  return {
    uploadId,
    status: 'open',
    fileName: input.fileName,
    contentType: input.contentType,
    byteSize: input.byteSize,
    retentionClass: input.retentionClass ?? 'original',
    partSizeBytes: 1_000_000,
    partCount: 1,
    uploadedParts: [],
    expiresAt: '2026-12-24T01:00:00.000Z',
    graceUntil: '2026-12-24T02:00:00.000Z',
    uploadGrant: {
      url: `https://platform.test/uploads/${uploadId}/grant`,
      method: 'PUT',
      expiresAt: '2026-12-24T01:00:00.000Z',
    },
  }
}

function referenceOf(metadata: CanvasJsonObject, field: string): CanvasJsonObject {
  const value = metadata[field]
  assert.equal(typeof value, 'object')
  assert.ok(value !== null && !Array.isArray(value))
  return value as CanvasJsonObject
}

function uploadPlatform(): CanvasArchiveImportDeps['platform'] {
  const created = new Map<string, { contentType: string }>()
  let seq = 0
  return {
    createUpload: async (_caller, input) => {
      seq += 1
      const uploadId = `upl_${seq}`
      created.set(uploadId, { contentType: input.contentType })
      return uploadResponse(uploadId, input)
    },
    completeUpload: async (_caller, uploadId, input) => {
      const source = created.get(uploadId)
      if (source === undefined) throw new Error('unknown upload')
      return {
        deduplicated: false,
        version: {
          versionId: `ver_${uploadId}`,
          status: 'ready' as const,
          sha256: input.sha256,
          byteSize: input.byteSize,
          contentType: source.contentType,
          fileName: 'media.bin',
          retentionClass: 'original' as const,
          createdAt: '2026-12-26T00:00:00.000Z',
          graceUntil: '2026-12-26T01:00:00.000Z',
          retentionUntil: '2026-12-27T00:00:00.000Z',
        },
      }
    },
    acquireHold: async () => undefined,
    releaseHold: async () => undefined,
  }
}

test('IC-001-B 导入把节点素材引用重映射到本次登记的资产，派生节点沿用来源媒体', async () => {
  const { registrations, canvases } = await importSample()
  assert.equal(registrations.length, 1)
  const assets = registrations[0]!.assets
  assert.equal(assets.length, 2)
  const videoAsset = assets.find((asset) => asset.sha256 === sha256(videoBytes))
  const frameAsset = assets.find((asset) => asset.sha256 === sha256(frameBytes))
  assert.ok(videoAsset !== undefined && frameAsset !== undefined)
  assert.notEqual(videoAsset.assetId, frameAsset.assetId)
  const canvas = canvases[0]!
  assert.equal(canvas.version, 1)
  assert.equal(canvas.createdAt, '2026-12-23T04:51:06.541Z')
  const video = canvas.document.nodes.find((node) => node.id === 'video-1')!
  const frame = canvas.document.nodes.find((node) => node.id === 'frame-1')!
  const text = canvas.document.nodes.find((node) => node.id === 'text-1')!
  assert.equal(video.metadata.storageKey, 'video:clip')
  assert.equal(frame.metadata.storageKey, 'image:frame')
  assert.equal(frame.metadata.sourceStorageKey, 'video:clip')
  assert.equal(canvas.document.edges[0]!.referenceOrder, 0)
  const videoReference = referenceOf(video.metadata, 'assetReference')
  const videoSource = referenceOf(video.metadata, 'sourceAssetReference')
  const frameReference = referenceOf(frame.metadata, 'assetReference')
  const textReference = referenceOf(text.metadata, 'assetReference')
  const expectedVideo = {
    assetId: videoAsset.assetId,
    referenceId: videoAsset.references[0]!.referenceId,
    versionId: videoAsset.platformVersionId,
    versionLinkId: videoAsset.linkId,
  }
  assert.deepEqual(videoReference, expectedVideo)
  assert.deepEqual(videoSource, expectedVideo)
  assert.deepEqual(frameReference, expectedVideo)
  assert.notEqual(frameReference.assetId, frameAsset.assetId)
  assert.deepEqual(textReference, oldReference)
})

async function importSample() {
  const parsed = parseImportArchive(archive(), { workbench: 'ic', fileName: 'remap.zip' })
  assert.equal(parsed.report.ready, true, JSON.stringify(parsed.report.findings))
  const conversion = parseCanvasArchiveProjects(parsed)
  assert.equal(conversion.ok, true)
  const store = new CanvasProjectStore({ now: () => '2026-12-26T00:00:00.000Z' })
  const registrations: RegisterInput[] = []
  const canvases = await importCanvasArchive(
    {
      scope,
      parsed,
      projects: conversion.projects,
      caller,
      idFactory: sequentialIds(),
      uploadPart: async () => true,
    },
    {
      canvasStore: { importArchive: async (input) => store.importArchive(input) },
      assetStore: {
        findReusableImportVersion: async () => null,
        registerImportedAssets: async (input) => {
          registrations.push(input)
        },
        deleteImportedAssets: async () => undefined,
        enqueueReleaseOutbox: async () => ({}) as never,
      },
      platform: uploadPlatform(),
    },
  )
  return { registrations, canvases }
}
