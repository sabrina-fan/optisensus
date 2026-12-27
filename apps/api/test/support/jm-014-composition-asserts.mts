import assert from 'node:assert/strict'
import { assetLibraryHolderId } from '../../src/asset-records.ts'
import type { AssetsPlatformStub } from './assets-platform-stub.mts'
import type { AssetView } from './assets-http-flow.mts'
import {
  archivedComposition,
  archivedDownloadBytes,
  projectArchiveIds,
  projectAssets,
  readFinalBytes,
  type CompositionView,
  type FinalCompositionsState,
} from './jm-014-composition-fixtures.mts'
import { assertComposedClip, sha256Of, type COLOR_RGB } from './jm-014-composition-media.mts'
import type { SegmentBase } from './jm-013-segment-review-fixtures.mts'

export function assertPolicy(
  state: FinalCompositionsState,
  expected: { width: number; height: number } = { width: 720, height: 1280 },
): void {
  assert.deepEqual(state.policy.composition, {
    width: expected.width,
    height: expected.height,
    fps: 24,
    videoCodec: 'h264',
    pixelFormat: 'yuv420p',
    audioCodec: 'aac',
    audioChannels: 1,
    audioSampleRate: 44100,
  })
  assert.equal(state.policy.billing.submitsToJimeng, false)
  assert.equal(state.policy.billing.consumesCredits, false)
  assert.ok(state.policy.billing.note.includes('不提交即梦'))
  assert.ok(state.policy.billing.note.includes('不消耗积分'))
  assert.equal(state.policy.license.provider, 'jimeng')
  assert.equal(state.policy.license.officialWatermarkFreeRequired, true)
  assert.equal(state.policy.license.watermarkEraseDefault, false)
  assert.equal(state.policy.license.watermarkEraseEnabled, false)
  assert.ok(state.policy.license.note.includes('官方无水印'))
  assert.ok(state.policy.license.note.includes('delogo'))
  const limitations = state.policy.limitations.join('\n')
  for (const keyword of [
    '按段落顺序',
    '720×1280',
    '480×854',
    '24fps',
    'AAC',
    '44.1kHz',
    '未通过复核',
    '历史版本',
  ]) {
    assert.ok(limitations.includes(keyword), `限制说明应包含 ${keyword}`)
  }
}

type ExpectedComposition = {
  taskId: string
  versionNumber: number
  durationSeconds: number
  frameCount: number
  durations: number[]
  versionNumbers?: number[]
  width?: number
  height?: number
  sourceSizes?: Array<{ width: number; height: number }>
}

function assertOutputFormat(composition: CompositionView, expected: ExpectedComposition): void {
  assert.equal(composition.versionNumber, expected.versionNumber)
  assert.equal(composition.output.fileName, `即梦成片-${expected.taskId}-v${expected.versionNumber}.mp4`)
  assert.equal(composition.output.contentType, 'video/mp4')
  assert.match(composition.output.sha256, /^[0-9a-f]{64}$/u)
  assert.match(composition.output.versionId, /^av_/u)
  assert.ok(composition.output.byteSize > 1000)
  assert.ok(
    Math.abs(composition.output.durationSeconds - expected.durationSeconds) <= 0.15,
    `成片时长应约 ${expected.durationSeconds}s，实际 ${composition.output.durationSeconds}s`,
  )
  assert.equal(composition.output.width, expected.width ?? 720)
  assert.equal(composition.output.height, expected.height ?? 1280)
  assert.equal(composition.output.fps, 24)
  assert.ok(
    Math.abs(composition.output.frameCount - expected.frameCount) <= 2,
    `成片帧数应约 ${expected.frameCount}，实际 ${composition.output.frameCount}`,
  )
  assert.equal(composition.output.videoCodec, 'h264')
  assert.equal(composition.output.pixelFormat, 'yuv420p')
  assert.equal(composition.output.audioCodec, 'aac')
  assert.equal(composition.output.audioChannels, 1)
  assert.equal(composition.output.audioSampleRate, 44100)
}

function assertSourceSegments(composition: CompositionView, expected: ExpectedComposition): void {
  assert.equal(composition.sourceSegments.length, expected.durations.length)
  for (const [index, source] of composition.sourceSegments.entries()) {
    assert.equal(source.index, index)
    assert.match(source.versionId, /^jmv_/u)
    if (expected.versionNumbers?.[index] !== undefined) {
      assert.equal(source.versionNumber, expected.versionNumbers[index])
    }
    assert.ok(
      Math.abs(source.durationSeconds - expected.durations[index]!) <= 0.15,
      `第${index + 1}段来源时长应约 ${expected.durations[index]}s，实际 ${source.durationSeconds}s`,
    )
    const sourceSize = expected.sourceSizes?.[index] ?? { width: 720, height: 1280 }
    assert.equal(source.width, sourceSize.width)
    assert.equal(source.height, sourceSize.height)
    assert.equal(source.fps, 24)
    assert.equal(source.hasAudio, true)
  }
}

function assertOutputAncillary(composition: CompositionView, expected: ExpectedComposition): void {
  assert.equal(composition.license.provider, 'jimeng')
  assert.equal(composition.license.officialWatermarkFree, true)
  assert.equal(composition.license.watermarkErase, false)
  assert.ok(Number.isFinite(Date.parse(composition.license.confirmedAt)))
  assert.match(composition.asset.assetId, /^ast_/u)
  assert.match(composition.asset.linkId, /^alv_/u)
  assert.ok(composition.asset.name.includes('即梦成片'))
  assert.ok(composition.asset.name.includes(`v${expected.versionNumber}`))
  assert.equal(composition.asset.category, 'video')
  assert.equal(composition.asset.purpose, 'output')
  assert.match(composition.archive.archiveId, /^arc_/u)
  assert.match(composition.archive.itemId, /^dit_/u)
  assert.equal(composition.archive.status, 'complete')
  assert.match(composition.archive.manifestSha256, /^[0-9a-f]{64}$/u)
  assert.match(composition.archive.archiveDate, /^\d{4}-\d{2}-\d{2}$/u)
  assert.ok(Number.isFinite(Date.parse(composition.createdAt)))
}

export function assertCompositionOutput(composition: CompositionView, expected: ExpectedComposition): void {
  assertOutputFormat(composition, expected)
  assertSourceSegments(composition, expected)
  assertOutputAncillary(composition, expected)
}

export async function assertStoredOutputFile(
  base: SegmentBase,
  composition: CompositionView,
  expected: {
    durationSeconds: number
    colors: Array<{ atSeconds: number; color: keyof typeof COLOR_RGB }>
    width?: number
    height?: number
  },
): Promise<Buffer> {
  const { bytes, grant } = await readFinalBytes(base, composition.compositionId, 'transfer')
  assert.equal(grant.purpose, 'transfer')
  assert.equal(grant.versionId, composition.output.versionId)
  assert.equal(bytes.length, composition.output.byteSize)
  assert.equal(sha256Of(bytes), composition.output.sha256)
  assertComposedClip(bytes, expected)
  return bytes
}

export async function assertCompositionAsset(
  base: SegmentBase,
  composition: CompositionView,
): Promise<AssetView> {
  const assets = await projectAssets(base)
  const asset = assets.find((entry) => entry.id === composition.asset.assetId)
  assert.ok(asset, `项目资产应包含 ${composition.asset.assetId}`)
  assert.equal(asset.name, composition.asset.name)
  assert.equal(asset.category, 'video')
  assert.equal(asset.purpose, 'output')
  assert.equal(asset.status, 'active')
  assert.ok(asset.currentVersion)
  assert.equal(asset.currentVersion.versionId, composition.output.versionId)
  assert.equal(asset.currentVersion.sha256, composition.output.sha256)
  assert.equal(asset.currentVersion.byteSize, composition.output.byteSize)
  assert.equal(asset.currentVersion.contentType, 'video/mp4')
  assert.equal(asset.currentVersion.fileName, composition.output.fileName)
  return asset
}

export async function assertCompositionArchive(
  base: SegmentBase,
  composition: CompositionView,
  expectedBytes?: Buffer,
): Promise<void> {
  const archive = await archivedComposition(base, composition.archive.archiveId)
  assert.equal(archive.id, composition.archive.archiveId)
  assert.equal(archive.workbench, 'jm')
  assert.equal(archive.projectId, base.project.id)
  assert.equal(archive.status, 'complete')
  assert.equal(archive.archiveKey, composition.archive.archiveKey)
  assert.equal(archive.archiveDate, composition.archive.archiveDate)
  assert.equal(archive.manifestSha256, composition.archive.manifestSha256)
  assert.equal(archive.items.length, 1)
  const item = archive.items[0]!
  assert.equal(item.id, composition.archive.itemId)
  assert.equal(item.itemKey, 'final')
  assert.equal(item.kind, 'final')
  assert.equal(item.fileName, composition.output.fileName)
  assert.equal(item.contentType, 'video/mp4')
  assert.equal(item.byteSize, composition.output.byteSize)
  assert.equal(item.sha256, composition.output.sha256)
  assert.equal(item.status, 'uploaded')
  assert.equal(item.versionId, composition.output.versionId)
  assert.equal(archive.manifest?.items[0]?.versionId, composition.output.versionId)
  assert.equal(archive.manifest?.items[0]?.sha256, composition.output.sha256)
  const downloaded = await archivedDownloadBytes(base, archive.id, item.id)
  if (expectedBytes) {
    assert.ok(downloaded.equals(expectedBytes), '归档下载内容应与实际成片文件一致')
  }
  assert.equal(sha256Of(downloaded), composition.output.sha256)
  const ids = await projectArchiveIds(base)
  assert.ok(ids.includes(archive.id), '归档列表应包含成片归档')
}

export function assertCompositionHolds(platform: AssetsPlatformStub, composition: CompositionView): void {
  const version = platform.version(composition.output.versionId)
  assert.ok(version, '平台应存在成片版本')
  assert.equal(version.status, 'ready')
  assert.equal(version.sha256, composition.output.sha256)
  assert.equal(version.byteSize, composition.output.byteSize)
  assert.ok(
    platform.isHeld(composition.output.versionId, assetLibraryHolderId(composition.asset.assetId)),
    '成片应持有项目资产引用 hold',
  )
  assert.ok(
    platform.isHeld(
      composition.output.versionId,
      `delivery:${composition.archive.archiveId}:${composition.archive.itemId}`,
    ),
    '成片应持有归档引用 hold',
  )
  assert.ok(
    platform.activeHolds(composition.output.versionId).length >= 3,
    '成片应同时持有合成、资产与归档 hold',
  )
}
