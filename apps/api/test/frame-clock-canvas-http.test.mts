import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import type { CanvasDocument } from '../src/canvas/index.ts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import type { PreviewScenario } from './support/preview-http-flow.mts'
import type { ProbeFixture } from './support/mp-003-simulator.mts'
import { createSyntheticGroup, createNamedProject } from './support/projects-http-flow.mts'
import { uploadNewAsset, syntheticPng, type UploadedAsset } from './support/assets-http-flow.mts'
import { previewContext, syntheticVideo } from './support/preview-http-flow.mts'
import { assertCanvasFailure, canvasPath, createCanvas, openCanvas } from './support/canvas-http-client.mts'
import type { ApiResponse } from './support/identity-http-client.mts'

const SHIFTED_PROBE: ProbeFixture = {
  width: 320,
  height: 180,
  codedWidth: 320,
  codedHeight: 180,
  rotation: 0,
  firstPts: 3_000,
  durationPts: 180_000,
  timeBaseNumerator: 1,
  timeBaseDenominator: 90_000,
  frameRateNumerator: 30,
  frameRateDenominator: 1,
  endConfirmed: true,
  hasAudio: false,
  videoCodec: 'h264',
  audioCodec: 'aac',
}

let env: ApiHttpTestEnvironment
let ctx: PermissionContext

function frameDocument(asset: UploadedAsset): CanvasDocument {
  return {
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'lines',
    showImageInfo: true,
    nodes: [
      {
        id: 'video-1',
        type: 'video',
        title: 'shifted-30fps.mp4',
        position: { x: 10, y: 20 },
        width: 340,
        height: 160,
        ports: [
          { id: 'in', direction: 'input', mediaType: 'video' },
          { id: 'out', direction: 'output', mediaType: 'video' },
        ],
        metadata: {
          storageKey: 'video:one',
          status: 'success',
          mimeType: 'video/mp4',
          bytes: asset.bytes.length,
          assetReference: {
            assetId: asset.asset.id,
            referenceId: asset.reference.id,
            versionId: asset.version.versionId,
          },
        },
      },
    ],
    edges: [],
    media: [
      {
        storageKey: 'video:one',
        path: 'projects/prj/files/shifted-30fps.mp4',
        mimeType: 'video/mp4',
        bytes: asset.bytes.length,
        sha256: asset.sha256,
      },
    ],
    chatSessions: [],
    activeChatId: null,
    agentConfig: null,
    autoTitlePending: false,
    sidePanel: { open: true, width: 280 },
    agentPanel: { open: false, width: 390 },
  }
}

function capture(
  scenario: PreviewScenario,
  canvasId: string,
  body: Record<string, unknown>,
): Promise<ApiResponse> {
  return ctx.client.request(`${canvasPath(scenario.group, canvasId)}/media/frame`, {
    method: 'POST',
    cookie: scenario.group.account.cookie,
    body,
  })
}

function completeRequests(): number {
  return env.platform.requests.filter(
    (entry) => entry.pathname.includes('/write-grants/') && entry.pathname.endsWith('/complete'),
  ).length
}

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'framecanvasclock',
    label: '画布时钟 API',
    media: true,
    previewWaitMs: 150,
  })
  ctx = previewContext(env)
})

after(async () => {
  await env?.stop()
})

type ShiftedSetup = {
  readonly group: Awaited<ReturnType<typeof createSyntheticGroup>>
  readonly project: Awaited<ReturnType<typeof createNamedProject>>
  readonly asset: UploadedAsset
  readonly canvas: Awaited<ReturnType<typeof createCanvas>>
}

async function createShiftedCanvas(groupName: string): Promise<ShiftedSetup> {
  const group = await createSyntheticGroup(ctx, groupName, 'ic')
  const project = await createNamedProject(ctx, group, '画布时钟项目')
  const asset = await uploadNewAsset(ctx, group, project, {
    fileName: 'shifted-30fps.mp4',
    contentType: 'video/mp4',
    bytes: syntheticVideo(31, 64),
    name: 'shifted-30fps',
    category: 'video',
    purpose: 'source',
  })
  assert.ok(env.simulator)
  env.simulator.setProbe(asset.version.versionId, SHIFTED_PROBE)
  const canvas = await createCanvas(ctx, group, { name: '非零首帧画布', document: frameDocument(asset) })
  return { group, project, asset, canvas }
}

function captureAt(
  setup: ShiftedSetup,
  canvasId: string,
  expectedVersion: number,
  currentTime: number,
): Promise<ApiResponse> {
  const scenario = { ctx, group: setup.group, project: setup.project, asset: setup.asset }
  return capture(scenario as PreviewScenario, canvasId, {
    expectedVersion,
    sourceNodeId: 'video-1',
    frame: 'current',
    currentTime,
  })
}

function frameOf(response: ApiResponse): Record<string, unknown> {
  return (response.body as { frame: Record<string, unknown> }).frame
}

test('画布非零首帧：0s/1s 按展示时钟选择绝对帧', async () => {
  const setup = await createShiftedCanvas('clock-canvas-one')
  env.simulator!.setFrameFixture(setup.asset.version.versionId, {
    bytes: syntheticPng(3, 96),
    width: 320,
    height: 180,
  })
  const oneSecond = await captureAt(setup, setup.canvas.id, setup.canvas.version, 1)
  assert.equal(oneSecond.status, 200, oneSecond.text)
  const firstFrame = frameOf(oneSecond)
  assert.equal(firstFrame.frameIndex, 30)
  assert.equal(firstFrame.timeSeconds, 1)
  assert.equal(completeRequests(), 1)
  const afterOne = await openCanvas(ctx, setup.group, setup.canvas.id)
  const oneNode = afterOne.document.nodes.find((entry) => entry.id === firstFrame.nodeId)
  assert.equal(oneNode?.metadata.frameIndex, 30)

  const zeroSeconds = await captureAt(setup, setup.canvas.id, afterOne.version, 0)
  assert.equal(zeroSeconds.status, 200, zeroSeconds.text)
  assert.equal(frameOf(zeroSeconds).frameIndex, 0)
  assert.equal(completeRequests(), 2)
})

test('画布帧区间不符：先拒绝时钟，不登记 completeWrite 版本', async () => {
  const setup = await createShiftedCanvas('clock-canvas-reject')
  const bytes = syntheticPng(3, 96)
  env.simulator!.setFrameFixture(setup.asset.version.versionId, { bytes, width: 320, height: 180 })
  const oneSecond = await captureAt(setup, setup.canvas.id, setup.canvas.version, 1)
  assert.equal(oneSecond.status, 200, oneSecond.text)
  const afterOne = await openCanvas(ctx, setup.group, setup.canvas.id)
  const beforeReject = completeRequests()

  env.simulator!.setFrameFixture(setup.asset.version.versionId, {
    bytes,
    width: 320,
    height: 180,
    actual: { pts: 93_000, timeBaseNumerator: 1, timeBaseDenominator: 90_000 },
    frameInterval: { index: 30, firstPts: 0, endPts: 96_000 },
  })
  const rejected = await captureAt(setup, setup.canvas.id, afterOne.version, 1)
  assertCanvasFailure(rejected, 422, 'CANVAS_FRAME_UNLOCATABLE')
  assert.equal(completeRequests(), beforeReject, '时钟不符时不得先完成登记版本')
  assert.deepEqual(await openCanvas(ctx, setup.group, setup.canvas.id), afterOne)
})
