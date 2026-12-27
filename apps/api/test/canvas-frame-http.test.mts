import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { after, before, test } from 'node:test'
import { startApiHttpTestEnvironment, type ApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import { assertFrameRevocation } from './support/canvas-frame-revocation.mts'
import type { CanvasDocument } from '../src/canvas/index.ts'
import type { PermissionContext } from './support/permissions-http-flow.mts'
import type { ApiResponse } from './support/identity-http-client.mts'
import type { PreviewScenario } from './support/preview-http-flow.mts'
import type { ProbeFixture } from './support/mp-003-simulator.mts'
import {
  createSyntheticGroup,
  createNamedProject,
  type SyntheticGroup,
} from './support/projects-http-flow.mts'
import { uploadNewAsset, syntheticPng, type UploadedAsset } from './support/assets-http-flow.mts'
import {
  previewContext,
  syntheticVideo,
  ensurePreview,
  previewRequestOf,
  proxyFixture,
} from './support/preview-http-flow.mts'
import { assertCanvasFailure, canvasPath, createCanvas, openCanvas } from './support/canvas-http-client.mts'

const FPS_PROBE: ProbeFixture = {
  width: 320,
  height: 180,
  codedWidth: 320,
  codedHeight: 180,
  rotation: 0,
  firstPts: 0,
  durationPts: 1200,
  timeBaseNumerator: 1,
  timeBaseDenominator: 1000,
  frameRateNumerator: 25,
  frameRateDenominator: 1,
  endConfirmed: true,
  hasAudio: false,
  videoCodec: 'h264',
  audioCodec: 'aac',
}

let env: ApiHttpTestEnvironment
let ctx: PermissionContext

type Scenario = PreviewScenario

async function newScenario(label: string): Promise<Scenario> {
  const group = await createSyntheticGroup(ctx, `frame-${label}`, 'ic')
  const project = await createNamedProject(ctx, group, `取帧项目 ${label}`)
  const asset = await uploadNewAsset(ctx, group, project, {
    fileName: 'cfr25.mp4',
    contentType: 'video/mp4',
    bytes: syntheticVideo(31, 64),
    name: 'cfr25',
    category: 'video',
    purpose: 'source',
  })
  assert.ok(env.simulator)
  assert.ok(env.previewCacheDir)
  env.simulator.setProbe(asset.version.versionId, FPS_PROBE)
  return {
    ctx,
    platform: env.platform,
    simulator: env.simulator,
    cacheDir: env.previewCacheDir,
    group,
    project,
    asset,
  }
}

function frameDocument(asset: UploadedAsset): CanvasDocument {
  return {
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'lines',
    showImageInfo: true,
    nodes: [
      {
        id: 'video-1',
        type: 'video',
        title: 'cfr25.mp4',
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
        path: 'projects/prj/files/cfr25.mp4',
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

function framePath(group: SyntheticGroup, canvasId: string): string {
  return `${canvasPath(group, canvasId)}/media/frame`
}

function bodyOf(response: { body: unknown }): Record<string, unknown> {
  return response.body as Record<string, unknown>
}

async function capture(
  scenario: Scenario,
  canvasId: string,
  body: Record<string, unknown>,
): Promise<ApiResponse> {
  return ctx.client.request(framePath(scenario.group, canvasId), {
    method: 'POST',
    cookie: scenario.group.account.cookie,
    body,
  })
}

function setFrameBytes(asset: UploadedAsset, seed: number, extra: Record<string, unknown> = {}): Buffer {
  const bytes = syntheticPng(seed, 96)
  assert.ok(env.simulator)
  env.simulator.setFrameFixture(asset.version.versionId, { bytes, width: 320, height: 180, ...extra })
  return bytes
}

before(async () => {
  env = await startApiHttpTestEnvironment({
    batch: 'canvasframe',
    label: '画布取帧 API',
    media: true,
    previewCacheTtlSeconds: 0,
    previewWaitMs: 150,
  })
  ctx = previewContext(env)
})

after(async () => {
  await env?.stop()
})

type CurrentCanvas = { version: number; document: CanvasDocument }

function assertCurrentFrameResponse(response: ApiResponse, bytes: Buffer) {
  assert.equal(response.status, 200, response.text)
  const canvas = bodyOf(response).canvas as CurrentCanvas
  const frame = bodyOf(response).frame as Record<string, unknown>
  assert.equal(canvas.version, 2)
  assert.equal(frame.frameIndex, 18)
  assert.equal(frame.timeSeconds, 0.75)
  assert.equal(frame.fps, 25)
  assert.equal(frame.position, 'current')
  assert.equal(frame.mimeType, 'image/png')
  assert.equal(frame.sha256, createHash('sha256').update(bytes).digest('hex'))
  assert.equal(frame.bytes, bytes.length)
  assert.equal(frame.width, 320)
  assert.equal(frame.height, 180)
  const nodeId = String(frame.nodeId)
  const edgeId = String(frame.edgeId)
  const node = canvas.document.nodes.find((entry) => entry.id === nodeId)
  assert.ok(node, '应生成图片节点')
  assert.equal(node.type, 'image')
  assert.equal(node.title, 'cfr25.mp4 当前帧')
  assert.equal(node.metadata.derivedKind, 'video-frame')
  assert.equal(node.metadata.frameIndex, 18)
  assert.equal(node.metadata.timeSeconds, 0.75)
  assert.equal(node.metadata.fps, 25)
  assert.equal(node.metadata.width, 320)
  assert.equal(node.metadata.height, 180)
  assert.equal(node.metadata.outputSha256, frame.sha256)
  assert.deepEqual(node.ports, [
    { id: 'in', direction: 'input', mediaType: 'image' },
    { id: 'out', direction: 'output', mediaType: 'image' },
  ])
  assert.deepEqual(
    canvas.document.edges.find((entry) => entry.id === edgeId),
    { id: edgeId, fromNodeId: 'video-1', fromPortId: 'out', toNodeId: nodeId, toPortId: 'in' },
  )
  const mediaEntry = canvas.document.media.find((entry) => entry.storageKey === node.metadata.storageKey)
  assert.ok(mediaEntry, '应记录 PNG 媒体摘要')
  assert.equal(mediaEntry.mimeType, 'image/png')
  assert.equal(mediaEntry.bytes, bytes.length)
  assert.equal(mediaEntry.sha256, frame.sha256)
  return { canvas, frame, nodeId }
}

async function captureFirstAndLast(
  scenario: Scenario,
  original: { id: string },
  asset: UploadedAsset,
): Promise<{ lastFrame: Record<string, unknown> }> {
  setFrameBytes(asset, 0)
  const first = await capture(scenario, original.id, {
    expectedVersion: 2,
    sourceNodeId: 'video-1',
    frame: 'first',
  })
  assert.equal(first.status, 200, first.text)
  assert.equal((bodyOf(first).frame as Record<string, unknown>).frameIndex, 0)
  assert.equal((bodyOf(first).frame as Record<string, unknown>).title, 'cfr25.mp4 首帧')
  assert.equal((bodyOf(first).canvas as { version: number }).version, 3)
  setFrameBytes(asset, 29)
  const last = await capture(scenario, original.id, {
    expectedVersion: 3,
    sourceNodeId: 'video-1',
    frame: 'last',
  })
  assert.equal(last.status, 200, last.text)
  const lastFrame = bodyOf(last).frame as Record<string, unknown>
  assert.equal(lastFrame.frameIndex, 29)
  assert.equal(lastFrame.timeSeconds, 1.199)
  assert.equal(lastFrame.title, 'cfr25.mp4 尾帧')
  assert.equal((bodyOf(last).canvas as { version: number }).version, 4)
  return { lastFrame }
}

test('当前帧 25fps 0.750 命中帧 18，首帧与尾帧各自生成 PNG 节点、来源连线并持久化', async () => {
  const scenario = await newScenario('positions')
  const bytes = setFrameBytes(scenario.asset, 18)
  const original = await createCanvas(ctx, scenario.group, {
    name: '取帧画布',
    document: frameDocument(scenario.asset),
  })
  const current = await capture(scenario, original.id, {
    expectedVersion: original.version,
    sourceNodeId: 'video-1',
    frame: 'current',
    currentTime: 0.75,
  })
  const verified = assertCurrentFrameResponse(current, bytes)
  assert.deepEqual(
    verified.canvas.document.nodes.find((entry) => entry.id === 'video-1'),
    original.document.nodes[0],
  )
  await captureFirstAndLast(scenario, original, scenario.asset)
  const reopened = await openCanvas(ctx, scenario.group, original.id)
  assert.equal(reopened.version, 4)
  assert.equal(reopened.document.nodes.length, 4)
  assert.equal(reopened.document.edges.length, 3)
  assert.equal(reopened.document.media.length, 4)
  const persisted = reopened.document.nodes.find((entry) => entry.id === verified.nodeId)
  assert.equal(persisted?.metadata.frameIndex, 18)
  assert.equal(persisted?.metadata.outputSha256, verified.frame.sha256)
})

test('无法定位、版本冲突、来源非法与平台失败均不建空节点且不改原画布', async () => {
  const scenario = await newScenario('reject')
  setFrameBytes(scenario.asset, 7)
  const canvas = await createCanvas(ctx, scenario.group, {
    name: '拒绝取帧画布',
    document: frameDocument(scenario.asset),
  })
  const before = await openCanvas(ctx, scenario.group, canvas.id)

  for (const body of [
    { expectedVersion: 1, sourceNodeId: 'video-1', frame: 'current', currentTime: 1.5 },
    { expectedVersion: 1, sourceNodeId: 'video-1', frame: 'current', currentTime: -0.1 },
  ]) {
    const response = await capture(scenario, canvas.id, body)
    assertCanvasFailure(response, 422, 'CANVAS_FRAME_UNLOCATABLE')
  }
  const missingTime = await capture(scenario, canvas.id, {
    expectedVersion: 1,
    sourceNodeId: 'video-1',
    frame: 'current',
  })
  assertCanvasFailure(missingTime, 400, 'CANVAS_FRAME_INPUT_INVALID')
  const conflict = await capture(scenario, canvas.id, {
    expectedVersion: 9,
    sourceNodeId: 'video-1',
    frame: 'first',
  })
  assertCanvasFailure(conflict, 412, 'CANVAS_VERSION_CONFLICT')
  const tampered = await capture(scenario, canvas.id, {
    expectedVersion: 1,
    sourceNodeId: 'video-1',
    frame: 'first',
    workspaceId: 'ws_other',
  })
  assertCanvasFailure(tampered, 400, 'INVALID_CANVAS_INPUT')
  assert.deepEqual(await openCanvas(ctx, scenario.group, canvas.id), before)

  setFrameBytes(scenario.asset, 7, { actual: { pts: 500, timeBaseNumerator: 1, timeBaseDenominator: 1000 } })
  const mismatch = await capture(scenario, canvas.id, {
    expectedVersion: 1,
    sourceNodeId: 'video-1',
    frame: 'current',
    currentTime: 0.75,
  })
  assertCanvasFailure(mismatch, 422, 'CANVAS_FRAME_UNLOCATABLE')
  assert.deepEqual(await openCanvas(ctx, scenario.group, canvas.id), before)

  assert.ok(env.simulator)
  env.simulator.setFrameFixture(scenario.asset.version.versionId, {
    fail: { code: 'FRAME_DECODE_FAILED' },
  })
  const failed = await capture(scenario, canvas.id, {
    expectedVersion: 1,
    sourceNodeId: 'video-1',
    frame: 'first',
  })
  assertCanvasFailure(failed, 502, 'CANVAS_FRAME_FAILED')
  assert.deepEqual(await openCanvas(ctx, scenario.group, canvas.id), before)
})

test('素材引用缺失或非视频来源被拒绝，画布保持不变', async () => {
  const scenario = await newScenario('source')
  const document = frameDocument(scenario.asset)
  document.nodes.push({
    id: 'audio-1',
    type: 'audio',
    title: '音频',
    position: { x: 400, y: 20 },
    width: 300,
    height: 120,
    ports: [
      { id: 'in', direction: 'input', mediaType: 'audio' },
      { id: 'out', direction: 'output', mediaType: 'audio' },
    ],
    metadata: { storageKey: 'audio:one', mimeType: 'audio/wav', bytes: 100 },
  })
  document.media.push({
    storageKey: 'audio:one',
    path: 'projects/prj/files/a.wav',
    mimeType: 'audio/wav',
    bytes: 100,
    sha256: 'a'.repeat(64),
  })
  const canvas = await createCanvas(ctx, scenario.group, { name: '来源校验', document })
  const audio = await capture(scenario, canvas.id, {
    expectedVersion: canvas.version,
    sourceNodeId: 'audio-1',
    frame: 'first',
  })
  assertCanvasFailure(audio, 422, 'CANVAS_FRAME_SOURCE_INVALID')

  const noReference = frameDocument(scenario.asset)
  delete noReference.nodes[0]!.metadata.assetReference
  const missingRef = await createCanvas(ctx, scenario.group, {
    name: '缺少引用',
    document: noReference,
  })
  const response = await capture(scenario, missingRef.id, {
    expectedVersion: missingRef.version,
    sourceNodeId: 'video-1',
    frame: 'first',
  })
  assertCanvasFailure(response, 422, 'CANVAS_FRAME_SOURCE_INVALID')
  assert.deepEqual(await openCanvas(ctx, scenario.group, canvas.id), canvas)
})

test('预览时间经 SH-002-P 代理映射到原片时间后取帧', async () => {
  const scenario = await newScenario('preview')
  const proxyBytes = syntheticVideo(81, 80)
  assert.ok(env.simulator)
  env.simulator.setTranscodeFixture(scenario.asset.version.versionId, {
    ...proxyFixture(proxyBytes),
    durationPts: 1200,
    timeBaseNumerator: 1,
    timeBaseDenominator: 1000,
  })
  const bytes = setFrameBytes(scenario.asset, 18)
  const canvas = await createCanvas(ctx, scenario.group, {
    name: '预览取帧',
    document: frameDocument(scenario.asset),
  })
  const unavailable = await capture(scenario, canvas.id, {
    expectedVersion: canvas.version,
    sourceNodeId: 'video-1',
    frame: 'current',
    previewTimeSeconds: '0.75',
  })
  assertCanvasFailure(unavailable, 409, 'CANVAS_FRAME_PREVIEW_UNAVAILABLE')
  const ensured = await ensurePreview(ctx, previewRequestOf(scenario))
  assert.equal(ensured.status, 200, ensured.text)
  const mapped = await capture(scenario, canvas.id, {
    expectedVersion: canvas.version,
    sourceNodeId: 'video-1',
    frame: 'current',
    previewTimeSeconds: '0.75',
  })
  assert.equal(mapped.status, 200, mapped.text)
  const frame = bodyOf(mapped).frame as Record<string, unknown>
  assert.equal(frame.frameIndex, 18)
  assert.equal(frame.previewMapped, true)
  assert.equal(frame.timeSeconds, 0.75)
  assert.equal(frame.sha256, createHash('sha256').update(bytes).digest('hex'))
})

test('IC-003 持有 PNG 期间撤权拒绝保存并清理引用，不影响并发取帧的合法用户', { timeout: 30000 }, async () => {
  await assertFrameRevocation(env, ctx, async (label) => {
    const { group, asset } = await newScenario(label)
    return { group, document: frameDocument(asset), bytes: setFrameBytes(asset, 18) }
  })
})
