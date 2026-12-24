import assert from 'node:assert/strict'
import { previewHolderId } from '../../src/asset-preview-cache.ts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { assetsPath, readGrantBytes, requestReadGrant } from './assets-http-flow.mts'
import {
  assertOriginalReadable,
  ensurePreview,
  executionsOf,
  fetchUrlBytes,
  mapPreview,
  preparePreviewScenario,
  previewRequestOf,
  proxyFixture,
  submissionsOf,
  syntheticVideo,
  type PreviewRequest,
  type PreviewScenario,
} from './preview-http-flow.mts'

export type PreviewView = {
  state: string
  assetId: string
  sourceVersionId: string
  recipe: { id: string; width: number; height: number; fps: number; fit: string }
  source: Record<string, unknown>
  proxy?: Record<string, unknown>
  playback?: { url: string; method: string; expiresAt: string }
  lease: { id: string; expiresAt: string } | null
  cache: { state: string; hit: boolean; scopeHash: string; expiresAt?: string }
  coverage: {
    sourceSeconds: string
    proxySeconds: string
    gaps: { kind: string; startSeconds: string; endSeconds: string; prompt: string }[]
    warnings: { code: string; message: string }[]
  }
  export: { usesOriginal: boolean; sourceVersionId: string; proxyVersionId?: string; message: string }
}

export function previewOf(response: { body: unknown }): PreviewView {
  return (response.body as { preview: PreviewView }).preview
}

type PreviewScenarioAndRequest = {
  s: PreviewScenario
  request: PreviewRequest
}

function assertMainRecipeAndSource(preview: PreviewView, s: PreviewScenario): void {
  assert.equal(preview.state, 'ready')
  assert.equal(preview.recipe.id, 'optisensus-preview-box1280x720-v1:1280x720@24')
  assert.equal(preview.recipe.width, 1280)
  assert.equal(preview.recipe.height, 720)
  assert.equal(preview.recipe.fps, 24)
  assert.equal(preview.source.width, 3840)
  assert.equal(preview.source.height, 2160)
  assert.equal(preview.source.rotation, 0)
  assert.equal(preview.source.firstPts, 500)
  assert.equal(preview.source.timeBaseNumerator, 1)
  assert.equal(preview.source.timeBaseDenominator, 1000)
  assert.equal(preview.source.frameRateNumerator, 24_000)
  assert.equal(preview.source.frameRateDenominator, 1001)
  assert.equal(preview.source.endConfirmed, true)
  assert.ok(preview.proxy)
  assert.equal(preview.proxy.width, 1280)
  assert.equal(preview.proxy.height, 720)
  assert.match(String(preview.proxy.sha256), /^[a-f0-9]{64}$/u)
  assert.equal(preview.cache.state, 'ready')
  assert.equal(preview.cache.hit, false)
  assert.match(preview.cache.scopeHash, /^[a-f0-9]{64}$/u)
  assert.equal(preview.cache.expiresAt !== undefined, true)
  assert.equal(preview.export.usesOriginal, true)
  assert.equal(preview.export.sourceVersionId, s.asset.version.versionId)
  assert.match(preview.export.message, /正式导出只读取原版本/u)
  assert.ok(preview.playback)
  assert.equal(preview.playback.method, 'GET')
  assert.ok(preview.lease)
  assert.match(preview.lease.id, /^pls_/u)
  assert.deepEqual(preview.coverage.gaps, [])
  assert.deepEqual(preview.coverage.warnings, [])
  assert.equal(preview.coverage.sourceSeconds, '6')
  assert.equal(preview.coverage.proxySeconds, '6')
}

async function assertMainPlaybackAndHold(
  playbackBytes: Buffer,
  s: PreviewScenario,
  preview: PreviewView,
): Promise<void> {
  assert.ok(preview.playback)
  const playback = await fetchUrlBytes(preview.playback.url)
  assert.equal(playback.status, 200)
  assert.deepEqual(playback.bytes, playbackBytes)
  assert.notDeepEqual(playback.bytes, s.asset.bytes)
  assert.equal(submissionsOf(s.simulator, s.asset.version.versionId).length, 1)
  const holder = previewHolderId(preview.cache.scopeHash, s.asset.sha256)
  const proxyVersionId = String(preview.proxy?.versionId)
  assert.notEqual(proxyVersionId, s.asset.version.versionId)
  assert.ok(s.platform.activeHolds(proxyVersionId).includes(holder))
  assert.equal(s.platform.activeHolds(s.asset.version.versionId).includes(holder), false)
}

async function assertMainReuse(input: PreviewScenarioAndRequest & { preview: PreviewView }): Promise<void> {
  const { s, request, preview } = input
  const second = await ensurePreview(s.ctx, request)
  assert.equal(second.status, 200, second.text)
  const secondPreview = previewOf(second)
  assert.equal(secondPreview.cache.hit, true)
  assert.equal(submissionsOf(s.simulator, s.asset.version.versionId).length, 1)
  assert.notEqual(secondPreview.lease?.id, preview.lease?.id)
}

export async function runMainPreviewScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const proxyBytes = syntheticVideo(200, 96)
  const s = await preparePreviewScenario(env, 'main', { seed: 11, fixture: proxyFixture(proxyBytes) })
  const request = previewRequestOf(s)
  const first = await ensurePreview(s.ctx, request)
  assert.equal(first.status, 200, first.text)
  const body = first.body as { status: string; preview: PreviewView }
  assert.equal(body.status, 'ok')
  const preview = body.preview
  assertMainRecipeAndSource(preview, s)
  await assertMainPlaybackAndHold(proxyBytes, s, preview)
  await assertMainReuse({ s, request, preview })
  await assertOriginalReadable(s.ctx, s)
}

function assertVfrCoverage(preview: PreviewView): void {
  assert.equal(preview.coverage.sourceSeconds, '21/5')
  assert.equal(preview.coverage.proxySeconds, '3')
  assert.equal(preview.coverage.gaps.length, 1)
  assert.equal(preview.coverage.gaps[0]?.startSeconds, '3')
  assert.equal(preview.coverage.gaps[0]?.endSeconds, '21/5')
}

type VfrMappingBody = {
  status: string
  mapping: {
    requestedSeconds: string
    pointSeconds: string
    durationSeconds: string
    timeBase: { num: number; den: number }
    selection: {
      strategy: string
      point: { pts: number; timeBaseNumerator: number; timeBaseDenominator: number }
    }
    geometry: { rotation: number; swapped: boolean; orientation: string }
    gaps: unknown[]
    warnings: unknown[]
    export: { usesOriginal: boolean }
  }
}

async function assertVfrMapping(s: PreviewScenario, request: PreviewRequest): Promise<void> {
  const mapped = await mapPreview(s.ctx, request, '1.2349')
  assert.equal(mapped.status, 200, mapped.text)
  const body = mapped.body as VfrMappingBody
  assert.equal(body.status, 'ok')
  assert.equal(body.mapping.requestedSeconds, '12349/10000')
  assert.deepEqual(body.mapping.selection, {
    strategy: 'timestamp',
    point: { pts: 1234, timeBaseNumerator: 1, timeBaseDenominator: 1000 },
  })
  assert.equal(body.mapping.pointSeconds, '617/500')
  assert.equal(body.mapping.durationSeconds, '21/5')
  assert.deepEqual(body.mapping.timeBase, { num: 1, den: 1000 })
  assert.equal(body.mapping.geometry.orientation, 'landscape')
  assert.equal(body.mapping.gaps.length, 1)
  assert.deepEqual(body.mapping.warnings, [])
  assert.equal(body.mapping.export.usesOriginal, true)
}

async function assertVfrRejections(s: PreviewScenario, request: PreviewRequest): Promise<void> {
  const gap = await mapPreview(s.ctx, request, '3.5')
  assert.equal(gap.status, 422)
  const gapBody = gap.body as { code: string; message: string; prompt: string; gap: { startSeconds: string } }
  assert.equal(gapBody.code, 'MISSING_FRAME')
  assert.match(gapBody.prompt, /缺少代理帧/u)
  assert.match(gapBody.message, /3-21\/5/u)
  assert.equal(gapBody.gap.startSeconds, '3')
  const edge = await mapPreview(s.ctx, request, '2.999')
  assert.equal(edge.status, 200)
  const end = await mapPreview(s.ctx, request, '4.2')
  assert.equal(end.status, 422)
  assert.equal((end.body as { code: string }).code, 'OUT_OF_RANGE')
  const negative = await mapPreview(s.ctx, request, -1)
  assert.equal(negative.status, 422)
  assert.match((negative.body as { message: string }).message, /不能为负/u)
  const invalid = await mapPreview(s.ctx, request, 'abc')
  assert.equal(invalid.status, 400)
  assert.equal((invalid.body as { code: string }).code, 'INVALID_TIME')
}

export async function runVfrMappingScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const s = await preparePreviewScenario(env, 'vfr', {
    seed: 12,
    probe: { durationPts: 4200, firstPts: 500, timeBaseDenominator: 1000 },
    fixture: proxyFixture(syntheticVideo(201), { durationPts: 3000, timeBaseDenominator: 1000 }),
  })
  const request = previewRequestOf(s)
  const before = await mapPreview(s.ctx, request, '1.2')
  assert.equal(before.status, 409)
  assert.equal((before.body as { code: string }).code, 'PREVIEW_NOT_READY')
  const ensured = await ensurePreview(s.ctx, request)
  assert.equal(ensured.status, 200, ensured.text)
  assertVfrCoverage(previewOf(ensured))
  await assertVfrMapping(s, request)
  await assertVfrRejections(s, request)
}

export async function runRotatedPreviewScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const s = await preparePreviewScenario(env, 'rotated', {
    seed: 13,
    probe: {
      width: 2160,
      height: 3840,
      codedWidth: 3840,
      codedHeight: 2160,
      rotation: 90,
      durationPts: 2000,
      frameRateNumerator: 60_000,
      frameRateDenominator: 1001,
      endConfirmed: false,
      endReason: 'moov_pts_missing',
    },
    fixture: proxyFixture(syntheticVideo(202), { durationPts: 2000, timeBaseDenominator: 1000 }),
  })
  const request = previewRequestOf(s)
  const ensured = await ensurePreview(s.ctx, request)
  assert.equal(ensured.status, 200, ensured.text)
  const preview = previewOf(ensured)
  assert.equal(preview.recipe.id, 'optisensus-preview-box1280x720-v1:404x720@30')
  assert.equal(preview.recipe.width, 404)
  assert.equal(preview.recipe.height, 720)
  assert.equal(preview.recipe.fps, 30)
  assert.equal(preview.source.rotation, 90)
  assert.equal(preview.proxy?.width, 404)
  assert.equal(preview.proxy?.height, 720)
  assert.deepEqual(
    preview.coverage.warnings.map((warning) => warning.code),
    ['END_UNCONFIRMED'],
  )
  const mapped = await mapPreview(s.ctx, request, '0.75')
  assert.equal(mapped.status, 200, mapped.text)
  const mapping = (mapped.body as { mapping: Record<string, unknown> }).mapping
  assert.deepEqual(mapping.geometry, {
    ok: true,
    width: 2160,
    height: 3840,
    codedWidth: 3840,
    codedHeight: 2160,
    rotation: 90,
    swapped: true,
    orientation: 'portrait',
  })
  const invalid = await mapPreview(s.ctx, request, '2')
  assert.equal(invalid.status, 422)
  assert.equal((invalid.body as { code: string }).code, 'OUT_OF_RANGE')
}

export async function runExportIsolationScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const s = await preparePreviewScenario(env, 'export', {
    seed: 15,
    fixture: proxyFixture(syntheticVideo(204)),
  })
  const request = previewRequestOf(s)
  const ensured = await ensurePreview(s.ctx, request)
  assert.equal(ensured.status, 200, ensured.text)
  const preview = previewOf(ensured)
  const proxyVersionId = String(preview.proxy?.versionId)
  const transfer = await requestReadGrant(
    s.ctx,
    s.group,
    s.project,
    s.asset.asset.id,
    s.asset.version.versionId,
    'transfer',
  )
  assert.equal(transfer.status, 201)
  const grant = (transfer.body as { grant: Record<string, unknown> }).grant
  assert.equal(grant.versionId, s.asset.version.versionId)
  assert.notEqual(grant.versionId, proxyVersionId)
  const bytes = await readGrantBytes(transfer)
  assert.deepEqual(bytes.bytes, s.asset.bytes)
  assert.notDeepEqual(bytes.bytes, syntheticVideo(204))
  const proxyAsAssetVersion = await requestReadGrant(
    s.ctx,
    s.group,
    s.project,
    s.asset.asset.id,
    proxyVersionId,
    'transfer',
  )
  assert.equal(proxyAsAssetVersion.status, 403)
  assert.equal((proxyAsAssetVersion.body as { code: string }).code, 'ASSET_VERSION_FORBIDDEN')
  const ensureProxy = await ensurePreview(s.ctx, { ...request, versionId: proxyVersionId })
  assert.equal(ensureProxy.status, 403)
  const assets = await s.ctx.client.request(assetsPath(s.group, s.project.id), {
    cookie: s.group.account.cookie,
  })
  assert.equal((assets.body as { assets: unknown[] }).assets.length, 1)
}

export async function runPendingScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const proxyBytes = syntheticVideo(205)
  const held = await preparePreviewScenario(env, 'hold', {
    seed: 16,
    fixture: proxyFixture(proxyBytes, { hold: true }),
  })
  const heldReq = previewRequestOf(held)
  const pending = await ensurePreview(held.ctx, heldReq)
  assert.equal(pending.status, 202, pending.text)
  assert.equal((pending.body as { status: string }).status, 'pending')
  const pendingPreview = previewOf(pending)
  assert.equal(pendingPreview.state, 'pending')
  assert.equal(pendingPreview.playback, undefined)
  assert.equal(pendingPreview.lease, null)
  assert.equal(pendingPreview.cache.state, 'pending')
  const execution = executionsOf(held.simulator, held.asset.version.versionId)[0]
  assert.ok(execution)
  assert.equal(execution.status, 'queued')
  await held.simulator.completeUploaded(execution.executionId)
  const resumed = await ensurePreview(held.ctx, heldReq)
  assert.equal(resumed.status, 200, resumed.text)
  assert.equal(previewOf(resumed).cache.hit, false)
  assert.equal(executionsOf(held.simulator, held.asset.version.versionId).length, 1)
  assert.equal(submissionsOf(held.simulator, held.asset.version.versionId).length, 1)
  assert.equal(held.simulator.executionOf(execution.executionId)?.status, 'succeeded')
}

export async function runDiscoveryScenario(env: ApiHttpTestEnvironment): Promise<void> {
  const dropped = await preparePreviewScenario(env, 'drop-receipt', {
    seed: 17,
    fixture: proxyFixture(syntheticVideo(206)),
  })
  dropped.simulator.dropNextReceiptAfterPersist()
  const droppedReq = previewRequestOf(dropped)
  const droppedFirst = await ensurePreview(dropped.ctx, droppedReq)
  assert.equal(droppedFirst.status, 200, droppedFirst.text)
  assert.equal(executionsOf(dropped.simulator, dropped.asset.version.versionId).length, 1)
  assert.equal(previewOf(droppedFirst).state, 'ready')
  const unknown = await preparePreviewScenario(env, 'drop-unknown', {
    seed: 18,
    fixture: proxyFixture(syntheticVideo(207)),
  })
  const unknownReq = previewRequestOf(unknown)
  unknown.simulator.dropNextReceiptAfterPersist()
  unknown.simulator.failNextLookup('503')
  const first = await ensurePreview(unknown.ctx, unknownReq)
  assert.equal(first.status, 202, first.text)
  assert.equal(previewOf(first).state, 'pending')
  const second = await ensurePreview(unknown.ctx, unknownReq)
  assert.equal(second.status, 200, second.text)
  assert.equal(previewOf(second).state, 'ready')
  assert.equal(executionsOf(unknown.simulator, unknown.asset.version.versionId).length, 1)
  const key = executionsOf(unknown.simulator, unknown.asset.version.versionId)[0]?.idempotencyKey
  assert.ok(key)
  const submissions = submissionsOf(unknown.simulator, unknown.asset.version.versionId)
  assert.equal(submissions.length, 2)
  assert.deepEqual(
    submissions.map((entry) => (entry.body as { idempotencyKey: string }).idempotencyKey),
    [key, key],
  )
  assert.equal(unknown.simulator.executions.size > 0, true)
}
