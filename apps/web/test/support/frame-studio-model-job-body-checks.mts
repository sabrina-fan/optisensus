import assert from 'node:assert/strict'
import { addCurrentAttachment } from '../../lib/frame-studio-attachments.ts'
import { resolveProbePoint } from '../../lib/frame-studio-frame-table.ts'
import {
  buildStudioJobBody,
  missingPartNumbers,
  partRange,
  playerMarkerOf,
  readPendingUpload,
  writePendingUpload,
  STUDIO_OUTPUT_SPEC,
} from '../../lib/frame-studio-job.ts'
import { secondsToPoint } from '../../lib/frame-studio-rational.ts'
import { jpegBytes, staticState, PROBE, TB } from './frame-studio-model-fixtures.mts'

function buildSampleJobBody() {
  assert.deepEqual(STUDIO_OUTPUT_SPEC, {
    format: 'jpeg',
    sizing: { mode: 'long-edge', maxLongEdge: 1280 },
    quality: 88,
  })
  assert.equal(playerMarkerOf('astv_1'), 'STUDIO-astv_1')
  const state = staticState()
  const current = addCurrentAttachment(state, {
    id: 'current-1',
    bytes: jpegBytes(),
    width: 1280,
    height: 720,
    savedSeconds: '0.042',
    versionId: 'astv_1',
    fileName: 'clip.mp4',
    displayWidth: 1920,
    displayHeight: 1080,
    sha256: 'abc',
  })
  if (!current.ok) throw new Error('current failed')
  const low = secondsToPoint('0.04166', TB)
  if (!low.ok) throw new Error('point failed')
  const resolved = resolveProbePoint(PROBE, low.point)
  if (!resolved.ok) throw new Error('resolve failed')
  const body = buildStudioJobBody({
    intentKey: 'cy-studio-test',
    projectRevision: 3,
    source: {
      assetId: 'ast_1',
      versionId: 'astv_1',
      fileName: 'clip.mp4',
      sha256: 'source-sha',
      byteSize: 100,
      objectVersion: 'obj-1',
      contentType: 'video/mp4',
    },
    sourceKind: 'sample',
    display: {
      displayWidth: 1920,
      displayHeight: 1080,
      rotation: 0,
      screenshotWidth: 1280,
      screenshotHeight: 720,
    },
    mapping: resolved.mapping,
    point: low.point,
    attachments: current.state.items,
    authorizationExpiresAt: '2026-01-01T00:00:00.000Z',
  })
  return { body, point: low.point, mapping: resolved.mapping }
}

function assertJobBodyValues(
  body: ReturnType<typeof buildStudioJobBody>,
  point: ReturnType<typeof buildSampleJobBody>['point'],
  mapping: ReturnType<typeof buildSampleJobBody>['mapping'],
): void {
  assert.equal(body.attachmentsBefore, 1)
  assert.deepEqual(body.selection, { strategy: 'timestamp', point })
  assert.deepEqual(body.mapping, mapping)
  assert.deepEqual(body.output, STUDIO_OUTPUT_SPEC)
  assert.equal((body.source as Record<string, unknown>).versionId, 'astv_1')
  assert.equal((body.source as Record<string, unknown>).marker, 'STUDIO-astv_1')
  assert.equal((body.source as Record<string, unknown>).width, 1920)
  assert.equal((body.attachments as unknown[]).length, 2)
  assert.equal(
    (body.attachments as Record<string, unknown>[])[1]?.marker,
    '[cy-frame seq=2 seconds=0.042 version=astv_1]',
  )
}

function assertClientPendingUploadStorage(): void {
  const data = new Map<string, string>()
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  }
  writePendingUpload(storage, 'ws-1', 'prj-1', {
    uploadId: 'upl_1',
    fileName: 'clip.mp4',
    byteSize: 70_000,
    contentType: 'video/mp4',
    sha256: 'sha',
    createdAt: '2026-01-01T00:00:00.000Z',
  })
  assert.equal(readPendingUpload(storage, 'ws-1', 'prj-1')?.uploadId, 'upl_1')
  assert.equal(readPendingUpload(storage, 'ws-2', 'prj-1'), undefined)
  writePendingUpload(storage, 'ws-1', 'prj-1', null)
  assert.equal(readPendingUpload(storage, 'ws-1', 'prj-1'), undefined)
  assert.deepEqual(
    missingPartNumbers({ partCount: 3, uploadedParts: [{ partNumber: 1 }, { partNumber: 3 }] }),
    [2],
  )
  assert.deepEqual(partRange(70_000, 32_768, 3), { start: 65_536, end: 70_000 })
}

export function assertJobBodyPolicy(): void {
  const { body, point, mapping } = buildSampleJobBody()
  assertJobBodyValues(body, point, mapping)
  assertClientPendingUploadStorage()
}
