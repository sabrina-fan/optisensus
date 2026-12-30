import type { EditorSnapshot } from '../../src/editor/types.ts'
import { readProjectZip } from '../../src/editor-delivery/zip.ts'
import { execFileSync } from 'node:child_process'
import { resolveTools } from '../../src/render/engine-support.ts'
import assert from 'node:assert/strict'
import type { FlowContext } from './identity-http-fixtures.mts'
import type { ApiHttpTestEnvironment } from './api-http-test-env.mts'
import { uploadNewAsset } from './assets-http-flow.mts'
import {
  editorStateOf,
  initEditor,
  requestEditor,
  saveEditorRevision,
  type EditorGroup,
} from './editor-http-flow.mts'
import {
  createDeliveryGroup,
  deliveryMedia,
  exportListOf,
  viewerAccount,
  downloadExportItem,
  exportOf,
  itemOf,
  probeVideoBytes,
  type ExportView,
} from './editor-delivery-fixtures.mts'

function ffmpeg(args: string[], input?: Buffer) {
  return execFileSync(resolveTools(undefined).ffmpegPath, ['-v', 'error', ...args, 'pipe:1'], {
    input,
    timeout: 20000,
    maxBuffer: 8 * 1024 * 1024,
  })
}

export async function seed(ctx: FlowContext, shape?: { width: number; height: number }, label?: string) {
  const target = await createDeliveryGroup(ctx, label ?? (shape ? 'wide' + shape.width : 'resolution'))
  const bytes = shape
    ? ffmpeg([
        '-f',
        'lavfi',
        '-i',
        `color=white:size=${shape.width}x${shape.height}:rate=24:duration=2`,
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv444p',
        '-movflags',
        'frag_keyframe+empty_moov',
        '-f',
        'mp4',
      ])
    : (await deliveryMedia()).sourceMp4
  const { asset, version } = await uploadNewAsset(ctx, target.group, target.project, {
    fileName: 'input.mp4',
    contentType: 'video/mp4',
    bytes,
    name: '合成片',
    category: 'video',
    purpose: 'source',
  })
  const init = await initEditor(ctx, target, {
    source: { assetId: asset.id, versionId: version.versionId },
    width: shape?.width ?? 320,
    height: shape?.height ?? 568,
    fps: 24,
    frameCount: 48,
    subtitles: [{ fromFrame: 12, toFrame: 36, text: '第零版' }],
  })
  assert.equal(init.status, 201, init.text)
  return target
}

export async function checkVideo(
  ctx: FlowContext,
  target: EditorGroup,
  view: ExportView,
  width: number,
  height: number,
) {
  const video = itemOf(view, 'video')
  assert.equal(video.status, 'ready', video.errorMessage ?? '')
  const mp4 = await downloadExportItem(ctx, target.group, {
    projectId: target.project.id,
    exportId: view.id,
    itemId: video.id,
  })
  const probe = await probeVideoBytes(mp4.bytes)
  assert.deepEqual(probe.video, { width, height, codec: 'h264', pixFmt: 'yuv420p', frames: 48 })
  assert.ok(probe.hasAudio)
  assert.ok(Math.abs(probe.duration - 2) < 0.05)
  return mp4.bytes
}

async function checkDenied(ctx: FlowContext, target: EditorGroup, body: unknown) {
  const create = (payload: unknown) =>
    requestEditor(ctx, target.group, target.project.id, '/exports', { method: 'POST', body: payload })
  const viewer = await viewerAccount(ctx, target.group, 'resolution')
  const denied = await requestEditor(ctx, target.group, target.project.id, '/exports', {
    method: 'POST',
    cookie: viewer.cookie,
    body,
  })
  assert.equal(denied.status, 403)
  for (const invalid of [
    { resolution: '4k' },
    { resolution: 720 },
    { width: 1920 },
    { resolution: null },
    { requestId: '' },
  ]) {
    assert.equal((await create(invalid)).status, 400)
  }
}

export async function runResolutionScenario(ctx: FlowContext, env: ApiHttpTestEnvironment) {
  const target = await seed(ctx)
  const create = (body: unknown) =>
    requestEditor(ctx, target.group, target.project.id, '/exports', { method: 'POST', body })
  const body = { revision: 0, resolution: '720p', requestId: 'same-test-request' }
  await checkDenied(ctx, target, body)
  const list = async () => exportListOf(await requestEditor(ctx, target.group, target.project.id, '/exports'))
  assert.equal((await list()).length, 0)
  const responses = await Promise.all([create(body), create(body)])
  assert.deepEqual(
    responses.map((r) => r.status).sort((a, b) => a - b),
    [200, 201],
  )
  const hd = exportOf(
    responses.find((r) => r.status === 201)!,
    201,
  )
  const replay = exportOf(await create(body), 200)
  assert.equal(replay.id, hd.id)
  assert.equal((await list()).length, 1)
  const movie = await checkVideo(ctx, target, hd, 720, 1280)
  checkTone(movie)
  env.platform.failNext('writeComplete')
  const full = exportOf(await create({ ...body, resolution: '1080p' }), 201)
  const item = itemOf(full, 'video')
  assert.equal(item.errorCode, 'EXPORT_UPLOAD_FAILED')
  const save = await saveEditorRevision(ctx, target, {
    expectedRevision: 0,
    replacements: [],
    subtitles: [{ fromFrame: 0, toFrame: 24, text: '新修订' }],
  })
  assert.equal(save.status, 201, save.text)
  const revised = exportOf(await create({ ...body, revision: 1 }), 201)
  assert.notEqual(revised.id, hd.id)
  assert.equal(await caption(ctx, target, revised), '1\n00:00:00,000 --> 00:00:01,000\n新修订\n')
  const retry = (value: unknown) =>
    requestEditor(ctx, target.group, target.project.id, `/exports/${full.id}/items/${item.id}/retry`, {
      method: 'POST',
      body: value,
    })
  assert.equal((await retry({ resolution: '720p' })).status, 400)
  const retries = await Promise.all([retry({}), retry({})])
  assert.deepEqual(
    retries.map((r) => r.status).sort((a, b) => a - b),
    [200, 409],
  )
  const retried = exportOf(
    retries.find((r) => r.status === 200)!,
    200,
  )
  assert.equal(itemOf(retried, 'video').attemptCount, 2)
  assert.equal(retried.revision, 0)
  await checkVideo(ctx, target, retried, 1080, 1920)
  assert.equal(await caption(ctx, target, retried), '1\n00:00:00,500 --> 00:00:01,500\n第零版\n')
  assert.equal((await retry({})).status, 409)
  assert.equal((await list()).length, 3)
}

async function caption(ctx: FlowContext, target: EditorGroup, view: ExportView) {
  const item = itemOf(view, 'subtitle')
  const srt = await downloadExportItem(ctx, target.group, {
    projectId: target.project.id,
    exportId: view.id,
    itemId: item.id,
  })
  return srt.bytes.toString()
}

export async function verifyAspect(ctx: FlowContext) {
  for (const [w, h, resolution, width, height] of [
    [426, 320, '720p', 1280, 720],
    [321, 241, '720p', 1280, 720],
    [320, 240, '1080p', 1920, 1080],
    [240, 240, '720p', 720, 720],
  ] as const) {
    const target = await seed(ctx, { width: w, height: h })
    const view = exportOf(
      await requestEditor(ctx, target.group, target.project.id, '/exports', {
        method: 'POST',
        body: { resolution },
      }),
      201,
    )
    assert.equal(view.snapshot.source.width, w)
    assert.equal(view.snapshot.source.height, h)
    const mp4 = await checkVideo(ctx, target, view, width, height)
    const pixels = ffmpeg(['-i', 'pipe:0', '-frames:v', '1', '-pix_fmt', 'gray', '-f', 'rawvideo'], mp4)
    const row = pixels.subarray((width * height) / 2, width * (height / 2 + 1))
    const start = row.findIndex((y) => y > 230)
    const end = row.findLastIndex((y) => y > 230)
    assert.ok(Math.abs(end - start + 1 - (height * w) / h) <= 2, '有效画面保持原比例')
    assert.ok(Math.abs(start - (width - 1 - end)) <= 2, '两侧留边居中')
    if (w !== h) assert.ok(row[0]! < 10 && row[width - 1]! < 10, '边缘留黑')
    const audio = ffmpeg(['-i', 'pipe:0', '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le'], mp4)
    assert.ok(audio.length >= 31000 && audio.every((byte) => byte === 0), '无声源补足静音轨')
  }
}

function checkTone(movie: Buffer) {
  const pcm = ffmpeg(['-i', 'pipe:0', '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le'], movie)
  const samples = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.length / 2)
  let peaks = 0
  for (let i = 1; i < samples.length; i++) if (samples[i - 1]! < 0 && samples[i]! >= 0) peaks++
  assert.ok(peaks > 850 && peaks < 920, '两秒原音应保留约 880 个周期')
}

async function colorLayer(
  ctx: FlowContext,
  target: EditorGroup,
  color: string,
  nodeId: string,
  instance: string,
) {
  const bytes = ffmpeg([
    '-f',
    'lavfi',
    '-i',
    'color=' + color + ':s=64x64',
    '-frames:v',
    '1',
    '-c:v',
    'png',
    '-f',
    'image2pipe',
  ])
  const { asset, version } = await uploadNewAsset(ctx, target.group, target.project, {
    fileName: color + '.png',
    contentType: 'image/png',
    bytes,
    name: color,
    category: 'image',
    purpose: 'source',
  })
  return {
    nodeId,
    instance,
    fromFrame: 12,
    toFrame: 36,
    assetId: asset.id,
    versionId: version.versionId,
    x: 50,
    y: 50,
  }
}

export async function verifyLayerDelivery(ctx: FlowContext) {
  const target = await seed(ctx, { width: 320, height: 568 }, 'layers')
  const main = await colorLayer(ctx, target, 'blue', 'video-main', 'main')
  const art = await colorLayer(ctx, target, 'red', 'scene-art', 'main')
  const copy = await colorLayer(ctx, target, 'lime', 'video-main', 'copy-1')
  for (const [index, replacements] of [
    [main, art, copy],
    [main, copy],
  ].entries()) {
    const saved = await saveEditorRevision(ctx, target, {
      expectedRevision: index,
      replacements,
      subtitles: [],
    })
    const active = editorStateOf(saved, 201).active
    assert.ok(active)
    const created = exportOf(
      await requestEditor(ctx, target.group, target.project.id, '/exports', {
        method: 'POST',
        body: { revision: index + 1 },
      }),
      201,
    )
    assert.deepEqual(created.summary, active.summary)
    assert.deepEqual(created.snapshot, active.snapshot)
    const movie = await checkVideo(ctx, target, created, 320, 568)
    const pixels = ffmpeg(
      ['-i', 'pipe:0', '-vf', 'scale=40:80', '-pix_fmt', 'rgb24', '-f', 'rawvideo'],
      movie,
    )
    const sample = (x: number, y: number, channel: number) => pixels[((20 * 80 + y) * 40 + x) * 3 + channel]!
    assert.ok(sample(10, 20, index === 0 ? 0 : 2) > 180, '左上插画还原后应露出蓝色主层')
    assert.ok(sample(30, 20, 1) > 180, '右上绿色副本')
    assert.ok(sample(20, 60, 2) > 180, '下方蓝色主层')
    const item = itemOf(created, 'project')
    const zip = await downloadExportItem(ctx, target.group, {
      projectId: target.project.id,
      exportId: created.id,
      itemId: item.id,
    })
    const manifest = JSON.parse(readProjectZip(zip.bytes).get('project/project.json')!.toString()) as {
      snapshot: EditorSnapshot
    }
    assert.deepEqual(
      manifest.snapshot.replacements.map((entry) => entry.instance),
      replacements.map((entry) => entry.instance),
    )
    assert.equal(manifest.snapshot.layers?.length, 3)
  }
}
