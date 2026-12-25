import assert from 'node:assert/strict'
import type { ConnectedBusinessClient } from '@optisensus/database'
import { seedLAsset, type LAssetSeed } from '../../../../infrastructure/database/support/mp-005-assets.mts'
import { seedRemakeReference } from '../../../../infrastructure/database/support/remake-references.mts'
import type { ApiResponse } from './identity-http-client.mts'
import type { ModelScenario } from './mp-005-harness.mts'

export type DepthJobInvocationView = {
  segmentIndex: number
  startFrame: number
  endFrame: number
  frameCount: number
  status: string
  invocationId?: string
  errorCode?: string
  errorMessage?: string
  cancelErrorCode?: string
}

export type DepthTrajectoryKeyView = {
  frameIndex: number
  dx: number
  dy: number
  weight: number
  angle: number
}

export type DepthTrajectoryView = {
  algorithm: string
  sourceFrameCount: number
  trackedFrames: number
  frameIntervalMs: number
  cameraCompensated: boolean
  keys: DepthTrajectoryKeyView[]
}

export type DepthJobResultView = {
  source: { assetVersionId: string; digest: string; mediaType: string }
  frameCount: number
  frameIntervalMs: number
  dimensions: { width: number; height: number }
  segmentCount: number
  reorderedFrames: number
  seam: { segmentCount: number; boundaryCount: number; overlapFrames: number; fusedFrames: number }
  trajectory: DepthTrajectoryView
  depthVideo: {
    contentType: string
    bytes: number
    sha256: string
    width: number
    height: number
    frameCount: number
    frameIntervalMs: number
    durationMs: number
  }
}

export type DepthJobView = {
  id: string
  trigger: string
  status: string
  purpose: string
  profileKey: string
  projectId: string
  source: { assetId: string; versionId: string; sha256: string; mediaType: string }
  canvasId: string | null
  sourceNodeId: string | null
  canvasBaseVersion: number | null
  referenceId: string | null
  frameCount: number
  frameIntervalMs: number
  segmentFrameLimit: number
  segmentOverlapFrames: number
  segmentCount: number
  includeMotionTrack: boolean
  parameters: Record<string, unknown>
  cameraMotion: { frame: number; dx: number; dy: number }[]
  invocations: DepthJobInvocationView[]
  result: DepthJobResultView | null
  error: { code: string; message: string; reason?: string; status?: number } | null
  writeback: unknown
  createdAt: string
  updatedAt: string
  deadlineAt: string
  submittedAt: string | null
  completedAt: string | null
  cancelRequestedAt: string | null
  videoAvailable: boolean
}

export type CanvasDocumentView = {
  viewport: { x: number; y: number; k?: number }
  backgroundMode: string
  showImageInfo: boolean
  nodes: {
    id: string
    type: string
    title: string
    position?: { x: number; y: number }
    width?: number
    height?: number
    ports: { id: string; direction: string; mediaType: string }[]
    metadata: Record<string, unknown>
  }[]
  edges: { id: string; fromNodeId: string; fromPortId: string; toNodeId: string; toPortId: string }[]
  media: { storageKey: string; path: string; mimeType: string; bytes: number; sha256: string }[]
}

export type CanvasView = {
  id: string
  name: string
  version: number
  status: string
  document: CanvasDocumentView
}

export const SOURCE_ASSET = 'asset_depth_http_src'
export const SOURCE_VERSION = 'pv_depth_http_src'
export const SOURCE_SHA = '1'.repeat(64)
export const OTHER_ASSET = 'asset_depth_http_other'
export const OTHER_VERSION = 'pv_depth_http_other'
export const OTHER_SHA = '3'.repeat(64)
export const REMAKE_ASSET = 'asset_depth_http_remake'
export const REMAKE_VERSION = 'pv_depth_http_remake'
export const REMAKE_SHA = '2'.repeat(64)
export const REMAKE_OBJECT_VERSION = 'obj_depth_http_remake_1'
export const REMAKE_REFERENCE = 'ref_depth_http_ok'
export const INDETERMINATE_REFERENCE = 'ref_depth_http_indeterminate'
export const INDET_ASSET = 'asset_depth_http_indet'
export const INDET_VERSION = 'pv_depth_http_indet'
export const MISSING_LINK_REFERENCE = 'ref_depth_http_no_link'
export const NOLINK_ASSET = 'asset_depth_http_nolink'
export const NOLINK_LINK_VERSION = 'pv_depth_http_nolink_real'
export const NOLINK_REF_VERSION = 'pv_depth_http_nolink_missing'
export const MISMATCH_SHA_REFERENCE = 'ref_depth_http_bad_sha'
export const BADSHA_ASSET = 'asset_depth_http_badsha'
export const BADSHA_VERSION = 'pv_depth_http_badsha'
export const BADSHA_LINK_SHA = '5'.repeat(64)
export const IMAGE_REFERENCE = 'ref_depth_http_image'
export const IMAGE_ASSET = 'asset_depth_http_image'
export const IMAGE_VERSION = 'pv_depth_http_image'
export const CANVAS_SOURCE_NODE = 'video-src'

export const CANVAS_BASE = (sc: ModelScenario): string =>
  `/v1/workbench/workspaces/${sc.group.workspaceId}/workbenches/${sc.group.workbench}/canvases`

export function canvasDocumentOf(overrides: Record<string, unknown> = {}): CanvasDocumentView {
  return {
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'lines',
    showImageInfo: true,
    nodes: [
      {
        id: CANVAS_SOURCE_NODE,
        type: 'video',
        title: '合成深度源片.mp4',
        position: { x: 10, y: 20 },
        width: 340,
        height: 160,
        ports: [
          { id: 'in', direction: 'input', mediaType: 'video' },
          { id: 'out', direction: 'output', mediaType: 'video' },
        ],
        metadata: {
          storageKey: 'video:depth-src',
          status: 'success',
          mimeType: 'video/mp4',
          bytes: 1024,
          assetReference: { assetId: SOURCE_ASSET, versionId: SOURCE_VERSION },
        },
      },
    ],
    edges: [],
    media: [
      {
        storageKey: 'video:depth-src',
        path: `projects/${SOURCE_ASSET}/files/source.mp4`,
        mimeType: 'video/mp4',
        bytes: 1024,
        sha256: SOURCE_SHA,
      },
    ],
    ...overrides,
  }
}

function probeOf(versionId: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    assetVersionId: versionId,
    sourceObjectVersion: REMAKE_OBJECT_VERSION,
    width: 1280,
    height: 720,
    codedWidth: 1280,
    codedHeight: 720,
    rotation: 0,
    firstPts: 0,
    durationPts: 90_000,
    timeBaseNumerator: 1,
    timeBaseDenominator: 90_000,
    frameRateNumerator: 30,
    frameRateDenominator: 1,
    endConfirmed: true,
    hasAudio: false,
    videoCodec: 'h264',
    formatName: 'mp4',
    ...overrides,
  }
}

function assetSeeds(sc: ModelScenario, projectId: string): LAssetSeed[] {
  const base = { workspaceId: sc.group.workspaceId, ownerNamespace: sc.group.namespace, projectId }
  return [
    {
      ...base,
      assetId: SOURCE_ASSET,
      versionId: SOURCE_VERSION,
      digest: SOURCE_SHA,
      contentType: 'video/mp4',
    },
    {
      ...base,
      assetId: OTHER_ASSET,
      versionId: OTHER_VERSION,
      digest: OTHER_SHA,
      contentType: 'video/mp4',
    },
    {
      ...base,
      assetId: REMAKE_ASSET,
      versionId: REMAKE_VERSION,
      digest: REMAKE_SHA,
      contentType: 'video/mp4',
    },
    {
      ...base,
      assetId: INDET_ASSET,
      versionId: INDET_VERSION,
      digest: '6'.repeat(64),
      contentType: 'video/mp4',
    },
    {
      ...base,
      assetId: NOLINK_ASSET,
      versionId: NOLINK_LINK_VERSION,
      digest: '7'.repeat(64),
      contentType: 'video/mp4',
    },
    {
      ...base,
      assetId: BADSHA_ASSET,
      versionId: BADSHA_VERSION,
      digest: BADSHA_LINK_SHA,
      contentType: 'video/mp4',
    },
    {
      ...base,
      assetId: IMAGE_ASSET,
      versionId: IMAGE_VERSION,
      digest: '4'.repeat(64),
      contentType: 'image/png',
    },
  ]
}

type ReferenceSeed = {
  id: string
  assetId: string
  sourceVersionId: string
  sha256: string
  contentType: string
  probe: Record<string, unknown>
}

function referenceSeeds(): ReferenceSeed[] {
  return [
    {
      id: REMAKE_REFERENCE,
      assetId: REMAKE_ASSET,
      sourceVersionId: REMAKE_VERSION,
      sha256: REMAKE_SHA,
      contentType: 'video/mp4',
      probe: probeOf(REMAKE_VERSION),
    },
    {
      id: INDETERMINATE_REFERENCE,
      assetId: INDET_ASSET,
      sourceVersionId: INDET_VERSION,
      sha256: '6'.repeat(64),
      contentType: 'video/mp4',
      probe: probeOf(INDET_VERSION, { endConfirmed: false }),
    },
    {
      id: MISSING_LINK_REFERENCE,
      assetId: NOLINK_ASSET,
      sourceVersionId: NOLINK_REF_VERSION,
      sha256: '7'.repeat(64),
      contentType: 'video/mp4',
      probe: probeOf(NOLINK_REF_VERSION),
    },
    {
      id: MISMATCH_SHA_REFERENCE,
      assetId: BADSHA_ASSET,
      sourceVersionId: BADSHA_VERSION,
      sha256: '9'.repeat(64),
      contentType: 'video/mp4',
      probe: probeOf(BADSHA_VERSION),
    },
    {
      id: IMAGE_REFERENCE,
      assetId: IMAGE_ASSET,
      sourceVersionId: IMAGE_VERSION,
      sha256: '4'.repeat(64),
      contentType: 'image/png',
      probe: probeOf(IMAGE_VERSION),
    },
  ]
}

async function seedReference(
  client: ConnectedBusinessClient,
  sc: ModelScenario,
  projectId: string,
  seed: ReferenceSeed,
): Promise<void> {
  const sourceVersion = seed.probe.sourceObjectVersion
  await seedRemakeReference(client, {
    id: seed.id,
    workspaceId: sc.group.workspaceId,
    ownerNamespace: sc.group.namespace,
    projectId,
    assetId: seed.assetId,
    sourceVersionId: seed.sourceVersionId,
    sourceObjectVersion:
      typeof sourceVersion === 'string' || typeof sourceVersion === 'number'
        ? String(sourceVersion)
        : REMAKE_OBJECT_VERSION,
    sha256: seed.sha256,
    contentType: seed.contentType,
    probe: seed.probe,
  })
}

export async function seedDepthData(input: {
  sc: ModelScenario
  projectId: string
  assets: ConnectedBusinessClient
  canvasDb: ConnectedBusinessClient
}): Promise<void> {
  for (const seed of assetSeeds(input.sc, input.projectId)) {
    await seedLAsset(input.assets, seed)
  }
  for (const seed of referenceSeeds()) {
    await seedReference(input.canvasDb, input.sc, input.projectId, seed)
  }
}

export function canvasOf(response: ApiResponse, status: number): CanvasView {
  assert.equal(response.status, status, response.text)
  const body = response.body as { status: string; canvas: CanvasView }
  assert.equal(body.status, 'ok')
  return body.canvas
}
