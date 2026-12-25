import assert from 'node:assert/strict'
import type { FlowContext } from './identity-http-fixtures.mts'
import { requestEditor } from './editor-http-flow.mts'
import {
  assertDownloadHeaders,
  downloadExportItem,
  errorOf,
  exportListOf,
  exportOf,
  extractAndVerifyPackage,
  itemOf,
  probeVideoBytes,
  type ExportView,
} from './editor-delivery-fixtures.mts'
import type { PauseSeed } from './editor-pause-http-setup.mts'

async function exportRevision(
  ctx: FlowContext,
  seed: PauseSeed,
  body: Record<string, unknown>,
): Promise<ExportView> {
  return exportOf(
    await requestEditor(ctx, seed.target.group, seed.target.project.id, '/exports', {
      method: 'POST',
      body,
    }),
    201,
  )
}

async function assertInitialSrt(ctx: FlowContext, seed: PauseSeed, exported: ExportView): Promise<void> {
  const subtitleItem = itemOf(exported, 'subtitle')
  const srt = await downloadExportItem(ctx, seed.target.group, {
    projectId: seed.target.project.id,
    exportId: exported.id,
    itemId: subtitleItem.id,
  })
  assertDownloadHeaders(srt, {
    contentType: 'application/x-subrip',
    kind: 'subtitle',
    fileName: subtitleItem.fileName,
  })
  const srtText = srt.bytes.toString('utf8')
  assert.ok(srtText.includes('00:00:00,000 --> 00:00:01,000\n开场口播'))
  assert.ok(srtText.includes('00:00:04,333 --> 00:00:05,333\n后段口播'))
}

async function assertInitialVideo(ctx: FlowContext, seed: PauseSeed, exported: ExportView): Promise<void> {
  const videoItem = itemOf(exported, 'video')
  const video = await downloadExportItem(ctx, seed.target.group, {
    projectId: seed.target.project.id,
    exportId: exported.id,
    itemId: videoItem.id,
  })
  assertDownloadHeaders(video, {
    contentType: 'video/mp4',
    kind: 'video',
    fileName: videoItem.fileName,
  })
  const probe = await probeVideoBytes(video.bytes)
  assert.equal(probe.video.frames, 180)
  assert.equal(probe.video.width, 360)
  assert.equal(probe.video.height, 640)
  assert.equal(probe.hasAudio, true)
  assert.ok(probe.duration > 5.7 && probe.duration < 6.3, `初版成片时长异常: ${probe.duration}`)
}

async function assertInitialPackage(ctx: FlowContext, seed: PauseSeed, exported: ExportView): Promise<void> {
  const projectItem = itemOf(exported, 'project')
  const zip = await downloadExportItem(ctx, seed.target.group, {
    projectId: seed.target.project.id,
    exportId: exported.id,
    itemId: projectItem.id,
  })
  assertDownloadHeaders(zip, {
    contentType: 'application/zip',
    kind: 'project',
    fileName: projectItem.fileName,
  })
  const pkg = await extractAndVerifyPackage({
    zipBytes: zip.bytes,
    revision: 0,
    exportId: exported.id,
    sourceBytes: seed.media.sourceMp4,
    expectedSubtitleText: '后段口播',
  })
  assert.equal(pkg.manifest.snapshot.source.asset.sha256.length, 64)
  assert.equal(pkg.manifest.snapshot.subtitles[1]?.fromFrame, 130)
  assert.equal(pkg.manifest.snapshot.subtitles[1]?.toFrame, 160)
}

export async function exportAndVerifyInitial(ctx: FlowContext, seed: PauseSeed): Promise<ExportView> {
  const exported = await exportRevision(ctx, seed, { revision: 0 })
  assert.equal(exported.revision, 0)
  assert.equal(exported.snapshot.pauseTrim?.enabled, false)
  await assertInitialSrt(ctx, seed, exported)
  await assertInitialVideo(ctx, seed, exported)
  await assertInitialPackage(ctx, seed, exported)
  return exported
}

async function assertTrimmedSrt(ctx: FlowContext, seed: PauseSeed, exported: ExportView): Promise<void> {
  const subtitleItem = itemOf(exported, 'subtitle')
  const srt = await downloadExportItem(ctx, seed.target.group, {
    projectId: seed.target.project.id,
    exportId: exported.id,
    itemId: subtitleItem.id,
  })
  assertDownloadHeaders(srt, {
    contentType: 'application/x-subrip',
    kind: 'subtitle',
    fileName: subtitleItem.fileName,
  })
  const srtText = srt.bytes.toString('utf8')
  assert.ok(srtText.includes('00:00:00,000 --> 00:00:01,000\n替换后的开场口播'))
  assert.ok(srtText.includes('00:00:02,233 --> 00:00:03,233\n后段口播'))
  assert.ok(!srtText.includes('00:00:04,333'))
}

async function assertTrimmedVideo(ctx: FlowContext, seed: PauseSeed, exported: ExportView): Promise<void> {
  const videoItem = itemOf(exported, 'video')
  const video = await downloadExportItem(ctx, seed.target.group, {
    projectId: seed.target.project.id,
    exportId: exported.id,
    itemId: videoItem.id,
  })
  assertDownloadHeaders(video, {
    contentType: 'video/mp4',
    kind: 'video',
    fileName: videoItem.fileName,
  })
  const probe = await probeVideoBytes(video.bytes)
  assert.equal(probe.video.codec, 'h264')
  assert.equal(probe.video.pixFmt, 'yuv420p')
  assert.equal(probe.video.frames, 117)
  assert.equal(probe.video.width, 360)
  assert.equal(probe.video.height, 640)
  assert.equal(probe.hasAudio, true)
  assert.ok(probe.duration > 3.7 && probe.duration < 4.2, `缩减成片时长异常: ${probe.duration}`)
}

type ManifestPauseTrim = {
  enabled: boolean
  analysisId?: string
  appliedCutIds: string[]
  cuts: { id: string; fromFrame: number; toFrame: number }[]
}

async function assertTrimmedPackage(ctx: FlowContext, seed: PauseSeed, exported: ExportView): Promise<void> {
  const projectItem = itemOf(exported, 'project')
  const zip = await downloadExportItem(ctx, seed.target.group, {
    projectId: seed.target.project.id,
    exportId: exported.id,
    itemId: projectItem.id,
  })
  assertDownloadHeaders(zip, {
    contentType: 'application/zip',
    kind: 'project',
    fileName: projectItem.fileName,
  })
  const pkg = await extractAndVerifyPackage({
    zipBytes: zip.bytes,
    revision: 3,
    exportId: exported.id,
    sourceBytes: seed.media.sourceMp4,
    replacementBytes: seed.media.sourceImage,
    expectedSubtitleText: '后段口播',
  })
  const manifestSnapshot = pkg.manifest.snapshot as typeof pkg.manifest.snapshot & {
    pauseTrim?: ManifestPauseTrim
  }
  assert.equal(manifestSnapshot.pauseTrim?.enabled, true)
  assert.deepEqual(manifestSnapshot.pauseTrim?.appliedCutIds, ['ptc_1_1700_3800'])
  assert.equal(manifestSnapshot.pauseTrim?.cuts[0]?.fromFrame, 51)
  assert.equal(manifestSnapshot.pauseTrim?.cuts[0]?.toFrame, 114)
  assert.equal(pkg.manifest.snapshot.subtitles[1]?.fromFrame, 130)
  assert.equal(pkg.manifest.snapshot.subtitles[1]?.toFrame, 160)
  const captions = pkg.members.get('project/captions.srt')!.toString('utf8')
  assert.ok(captions.includes('00:00:02,233 --> 00:00:03,233\n后段口播'))
  assert.ok(!captions.includes('00:00:04,333'))
}

export async function exportAndVerifyTrimmed(ctx: FlowContext, seed: PauseSeed): Promise<ExportView> {
  const exported = await exportRevision(ctx, seed, { revision: 3 })
  assert.equal(exported.revision, 3)
  assert.equal(exported.summary.description, '替换首秒 · 缩短停顿 1 处 · 保留原音轨')
  assert.equal(exported.summary.frameCount, 117)
  assert.equal(exported.snapshot.pauseTrim?.enabled, true)
  assert.equal(exported.snapshot.pauseTrim?.cuts.length, 1)
  assert.equal(exported.snapshot.audio.preserved, true)
  await assertTrimmedSrt(ctx, seed, exported)
  await assertTrimmedVideo(ctx, seed, exported)
  await assertTrimmedPackage(ctx, seed, exported)
  return exported
}

export async function assertLatestExportAndGuards(ctx: FlowContext, seed: PauseSeed): Promise<void> {
  const latest = await exportRevision(ctx, seed, {})
  assert.equal(latest.revision, 4)
  assert.equal(latest.summary.frameCount, 180)
  assert.equal(latest.snapshot.pauseTrim?.enabled, false)
  const srtItem = itemOf(latest, 'subtitle')
  const srt = await downloadExportItem(ctx, seed.target.group, {
    projectId: seed.target.project.id,
    exportId: latest.id,
    itemId: srtItem.id,
  })
  const srtText = srt.bytes.toString('utf8')
  assert.ok(srtText.includes('00:00:04,333 --> 00:00:05,333\n后段口播'))
  const exports = exportListOf(
    await requestEditor(ctx, seed.target.group, seed.target.project.id, '/exports'),
  )
  assert.deepEqual(
    exports.slice(0, 3).map((entry) => entry.revision),
    [4, 3, 0],
  )
  const missingRevision = await requestEditor(ctx, seed.target.group, seed.target.project.id, '/exports', {
    method: 'POST',
    body: { revision: 99 },
  })
  await errorOf(missingRevision, { status: 404, code: 'EXPORT_REVISION_NOT_FOUND' })
  const negative = await requestEditor(ctx, seed.target.group, seed.target.project.id, '/exports', {
    method: 'POST',
    body: { revision: -1 },
  })
  await errorOf(negative, { status: 400, code: 'DELIVERY_INVALID_INPUT' })
  const extra = await requestEditor(ctx, seed.target.group, seed.target.project.id, '/exports', {
    method: 'POST',
    body: { revision: 3, force: true },
  })
  await errorOf(extra, { status: 400, code: 'DELIVERY_INVALID_INPUT' })
}
