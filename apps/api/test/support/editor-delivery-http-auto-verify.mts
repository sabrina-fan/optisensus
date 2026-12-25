import assert from 'node:assert/strict'
import type { FlowContext } from './identity-http-fixtures.mts'
import { editorStateOf, requestEditor, saveEditorRevision, type EditorGroup } from './editor-http-flow.mts'
import {
  assertDownloadHeaders,
  downloadExportItem,
  exportListOf,
  exportOf,
  extractAndVerifyPackage,
  itemOf,
  probeVideoBytes,
  type DeliveryMedia,
  type ExportView,
} from './editor-delivery-fixtures.mts'

export const SOURCE_TASK = {
  kind: 'auto-edit',
  id: 'auto-task-1',
  version: 1,
  title: '自动剪辑源任务',
}

type Media = DeliveryMedia

export function assertExportOneFault(export1: ExportView): void {
  assert.equal(export1.revision, 1)
  const video = itemOf(export1, 'video')
  assert.equal(video.status, 'failed')
  assert.equal(video.errorCode, 'EXPORT_UPLOAD_FAILED')
  assert.match(video.errorMessage ?? '', /上传失败/u)
  assert.equal(video.attemptCount, 1)
  assert.equal(video.platformVersionId, null)
  for (const kind of ['subtitle', 'project'] as const) {
    const item = itemOf(export1, kind)
    assert.equal(item.status, 'ready')
    assert.equal(item.errorCode, null)
    assert.equal(item.errorMessage, null)
    assert.equal(item.attemptCount, 1)
    assert.ok(item.sha256 !== null && item.platformVersionId !== null && item.byteSize !== null)
  }
}

async function requestVideoRetry(
  ctx: FlowContext,
  target: EditorGroup,
  export1: ExportView,
): Promise<{ status: number; text: string; body: unknown }> {
  const video = itemOf(export1, 'video')
  return requestEditor(
    ctx,
    target.group,
    target.project.id,
    `/exports/${export1.id}/items/${video.id}/retry`,
    { method: 'POST', body: {} },
  )
}

async function retryVideoItem(
  ctx: FlowContext,
  target: EditorGroup,
  export1: ExportView,
): Promise<{ exportView: ExportView; fileName: string }> {
  const video = itemOf(export1, 'video')
  const beforeSubtitle = itemOf(export1, 'subtitle')
  const beforeProject = itemOf(export1, 'project')
  const notReady = await downloadExportItem(ctx, target.group, {
    projectId: target.project.id,
    exportId: export1.id,
    itemId: video.id,
  })
  assert.equal(notReady.status, 409)
  assert.equal((notReady.body as { code?: string }).code, 'EXPORT_ITEM_NOT_READY')
  const retried = await requestVideoRetry(ctx, target, export1)
  assert.equal(retried.status, 200, `重试失败: ${retried.text}`)
  const body = retried.body as { status?: string; item?: ExportView['items'][number]; export?: ExportView }
  assert.equal(body.status, 'ok')
  assert.ok(body.item)
  assert.ok(body.export)
  assert.equal(body.item.kind, 'video')
  assert.equal(body.item.status, 'ready')
  assert.equal(body.item.errorCode, null)
  assert.equal(body.item.errorMessage, null)
  assert.equal(body.item.attemptCount, 2)
  assert.ok(body.item.sha256 !== null && body.item.platformVersionId !== null)
  const subtitleAfter = itemOf(body.export, 'subtitle')
  const projectAfter = itemOf(body.export, 'project')
  assert.equal(subtitleAfter.platformVersionId, beforeSubtitle.platformVersionId)
  assert.equal(subtitleAfter.sha256, beforeSubtitle.sha256)
  assert.equal(projectAfter.platformVersionId, beforeProject.platformVersionId)
  assert.equal(projectAfter.sha256, beforeProject.sha256)
  const again = await requestVideoRetry(ctx, target, export1)
  assert.equal(again.status, 409)
  assert.equal((again.body as { code?: string }).code, 'EXPORT_ITEM_ALREADY_READY')
  return { exportView: body.export, fileName: body.item.fileName }
}

async function verifyVideoDownload(
  ctx: FlowContext,
  target: EditorGroup,
  export1: ExportView,
  fileName: string,
): Promise<void> {
  const video = itemOf(export1, 'video')
  const mp4 = await downloadExportItem(ctx, target.group, {
    projectId: target.project.id,
    exportId: export1.id,
    itemId: video.id,
  })
  assertDownloadHeaders(mp4, { contentType: 'video/mp4', kind: 'video', fileName })
  const probe = await probeVideoBytes(mp4.bytes)
  assert.deepEqual(probe.video, {
    codec: 'h264',
    width: 320,
    height: 568,
    frames: 48,
    pixFmt: 'yuv420p',
  })
  assert.equal(probe.hasAudio, true)
  assert.ok(Math.abs(probe.duration - 2) < 0.15)
}

export async function verifyFailedRetry(
  ctx: FlowContext,
  target: EditorGroup,
  export1: ExportView,
): Promise<{ export1: ExportView }> {
  const { exportView, fileName } = await retryVideoItem(ctx, target, export1)
  await verifyVideoDownload(ctx, target, exportView, fileName)
  return { export1: exportView }
}

export async function verifyDownloadsOne(
  ctx: FlowContext,
  group: EditorGroup['group'],
  export1: ExportView,
  media: Media,
): Promise<{ srt: Buffer; zipBytes: Buffer }> {
  const srtRes = await downloadExportItem(ctx, group, {
    projectId: export1.projectId,
    exportId: export1.id,
    itemId: itemOf(export1, 'subtitle').id,
  })
  assertDownloadHeaders(srtRes, {
    contentType: 'application/x-subrip',
    kind: 'subtitle',
    fileName: itemOf(export1, 'subtitle').fileName,
  })
  assert.equal(
    srtRes.bytes.toString('utf8'),
    '1\n00:00:00,000 --> 00:00:00,750\n改稿第一句\n\n2\n00:00:01,000 --> 00:00:01,500\n第二句\n',
  )
  const zipRes = await downloadExportItem(ctx, group, {
    projectId: export1.projectId,
    exportId: export1.id,
    itemId: itemOf(export1, 'project').id,
  })
  assertDownloadHeaders(zipRes, {
    contentType: 'application/zip',
    kind: 'project',
    fileName: itemOf(export1, 'project').fileName,
  })
  const pkg = await extractAndVerifyPackage({
    zipBytes: zipRes.bytes,
    revision: 1,
    exportId: export1.id,
    sourceBytes: media.sourceMp4,
    replacementBytes: media.sourceImage,
    expectedSubtitleText: '改稿第一句',
    sourceTask: SOURCE_TASK,
  })
  assert.equal(pkg.manifest.snapshot.subtitles.length, 2)
  assert.equal(itemOf(export1, 'video').fileName.includes('-r1.mp4'), true)
  return { srt: srtRes.bytes, zipBytes: zipRes.bytes }
}

async function saveSecondAutoRevision(
  ctx: FlowContext,
  target: EditorGroup,
  export1: ExportView,
): Promise<ExportView> {
  const imageId = export1.snapshot.replacements[0]!.asset.assetId
  const imageVersion = export1.snapshot.replacements[0]!.asset.versionId
  const second = await saveEditorRevision(ctx, target, {
    expectedRevision: 1,
    replacements: [{ fromFrame: 0, toFrame: 12, assetId: imageId, versionId: imageVersion }],
    subtitles: [
      { fromFrame: 0, toFrame: 12, text: '再次修改第一句' },
      { fromFrame: 24, toFrame: 36, text: '第二句' },
    ],
  })
  assert.equal(second.status, 201, `第二次修订失败: ${second.text}`)
  const reloaded = editorStateOf(await requestEditor(ctx, target.group, target.project.id, ''), 200)
  assert.equal(reloaded.currentRevision, 2)
  assert.equal(reloaded.revisions.length, 3)
  assert.equal(reloaded.active?.snapshot.subtitles[0]?.text, '再次修改第一句')
  const export2 = exportOf(
    await requestEditor(ctx, target.group, target.project.id, '/exports', { method: 'POST', body: {} }),
    201,
  )
  assert.equal(export2.revision, 2)
  for (const item of export2.items) {
    assert.equal(item.status, 'ready')
    assert.equal(item.attemptCount, 1)
  }
  return export2
}

async function verifySecondDownloads(
  ctx: FlowContext,
  target: EditorGroup,
  media: Media,
  export2: ExportView,
): Promise<void> {
  const srt2 = await downloadExportItem(ctx, target.group, {
    projectId: target.project.id,
    exportId: export2.id,
    itemId: itemOf(export2, 'subtitle').id,
  })
  assert.equal(
    srt2.bytes.toString('utf8'),
    '1\n00:00:00,000 --> 00:00:00,500\n再次修改第一句\n\n2\n00:00:01,000 --> 00:00:01,500\n第二句\n',
  )
  const zip2 = await downloadExportItem(ctx, target.group, {
    projectId: target.project.id,
    exportId: export2.id,
    itemId: itemOf(export2, 'project').id,
  })
  await extractAndVerifyPackage({
    zipBytes: zip2.bytes,
    revision: 2,
    exportId: export2.id,
    sourceBytes: media.sourceMp4,
    replacementBytes: media.sourceImage,
    expectedSubtitleText: '再次修改第一句',
    sourceTask: SOURCE_TASK,
  })
}

async function verifyHistoricalExports(
  ctx: FlowContext,
  target: EditorGroup,
  export1: ExportView,
  firstBytes: { srt: Buffer; zipBytes: Buffer },
): Promise<void> {
  const history = exportListOf(await requestEditor(ctx, target.group, target.project.id, '/exports'))
  assert.equal(history.length, 2)
  assert.deepEqual(
    history.map((entry) => entry.revision).sort((a, b) => a - b),
    [1, 2],
  )
  const historical = history.find((entry) => entry.id === export1.id)
  assert.ok(historical)
  assert.equal(historical.revision, 1)
  assert.equal(historical.snapshot.subtitles[0]?.text, '改稿第一句')
  const historicalZip = await downloadExportItem(ctx, target.group, {
    projectId: target.project.id,
    exportId: export1.id,
    itemId: itemOf(export1, 'project').id,
  })
  assert.deepEqual(historicalZip.bytes, firstBytes.zipBytes)
  const historicalSrt = await downloadExportItem(ctx, target.group, {
    projectId: target.project.id,
    exportId: export1.id,
    itemId: itemOf(export1, 'subtitle').id,
  })
  assert.deepEqual(historicalSrt.bytes, firstBytes.srt)
  const historyAgain = exportListOf(await requestEditor(ctx, target.group, target.project.id, '/exports'))
  assert.equal(historyAgain.length, 2)
}

export async function verifyReExport(
  ctx: FlowContext,
  target: EditorGroup,
  media: Media,
  export1: ExportView,
  firstBytes: { srt: Buffer; zipBytes: Buffer },
): Promise<void> {
  const export2 = await saveSecondAutoRevision(ctx, target, export1)
  await verifySecondDownloads(ctx, target, media, export2)
  await verifyHistoricalExports(ctx, target, export1, firstBytes)
}
