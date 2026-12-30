import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  attachmentLabel,
  displayDimensions,
  formatAttachmentSeconds,
  formatRationalTime,
  frameMarker,
  parseFrameMarker,
  pointToExactSeconds,
  proveBrowserDisplayedFrame,
  reconstructPtsFromMediaTime,
  savedSecondsOfPoint,
  screenshotDimensions,
  secondsToPoint,
} from '../lib/frame-studio-rational.ts'
import { resolveProbePoint } from '../lib/frame-studio-frame-table.ts'
import {
  normalizeGenericAttachment,
  sniffStaticImageType,
  validateStaticAttachmentCandidate,
  MAX_STUDIO_ATTACHMENT_BYTES,
} from '../lib/frame-studio-attachments.ts'
import { PROBE, TB, jpegBytes, pngBytes, webpBytes } from './support/frame-studio-model-fixtures.mts'
import { assertFrameTablePolicy } from './support/frame-studio-model-frame-table-checks.mts'
import { assertAttachmentStatePolicy } from './support/frame-studio-model-attachment-state-checks.mts'
import { assertJobBodyPolicy } from './support/frame-studio-model-job-body-checks.mts'
import { assertApiParserPolicy } from './support/frame-studio-model-api-parser-checks.mts'
import { uploadStudioPart } from '../lib/frame-studio-api.ts'

test('CY-007 普通分片仅接受当前会话和片号的回执', async (t) => {
  const upload = { uploadId: 'upl_1', contentType: 'video/mp4' }
  const valid = { status: 'ok', uploadId: upload.uploadId, partNumber: 2 }
  const receipts = [
    { ...valid, uploadId: 'upl_2' },
    { ...valid, partNumber: 1 },
    { status: 'ok', uploadId: upload.uploadId },
    valid,
  ]
  t.mock.method(globalThis, 'fetch', async () => Response.json(receipts.shift()))
  const send = () => uploadStudioPart('/jobs', upload, 2, new Blob(['test']))
  for (let i = 0; i < 3; i++) {
    const result = await send()
    assert.equal(result.ok, false)
    assert.equal(result.error.code, 'INVALID_RESPONSE')
  }
  assert.deepEqual(await send(), { ok: true, data: { partNumber: 2 } })
})

test('精确请求时间换算整数 PTS，41.66ms 与 41.67ms 同保存 0.042 但命中不同帧', () => {
  const low = secondsToPoint('0.04166', TB)
  const high = secondsToPoint('0.04167', TB)
  assert.equal(low.ok, true)
  assert.equal(high.ok, true)
  if (!low.ok || !high.ok) return
  assert.equal(low.point.pts, 12_498)
  assert.equal(high.point.pts, 12_501)
  assert.equal(savedSecondsOfPoint(low.point), '0.042')
  assert.equal(savedSecondsOfPoint(high.point), '0.042')
  assert.notEqual(low.point.pts, high.point.pts)
  assert.match(formatRationalTime(low.point), /PTS 12498/u)
  assert.match(formatRationalTime(high.point), /PTS 12501/u)
  assert.equal(pointToExactSeconds(high.point), 12501 / 300_000)
})

test('无法用整数时间基表示的请求点拒绝，不取整不吸附', () => {
  const result = secondsToPoint('0.000001', TB)
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.code, 'TIME_NOT_REPRESENTABLE')
  assert.match(result.message, /不取整|不吸附/u)
})

test('CFR 帧表按真实 PTS 分界，低点红帧 0、高点绿帧 1，越界/空隙/未知/时间基不符分别拒绝', () => {
  assertFrameTablePolicy()
})

test('浏览器实际显示帧 mediaTime 只证明落在映射区间的整数 PTS，未回调/失配/歧义拒绝', () => {
  const low = secondsToPoint('0.04166', TB)
  const high = secondsToPoint('0.04167', TB)
  if (!low.ok || !high.ok) throw new Error('seconds conversion failed')
  const frame0 = resolveProbePoint(PROBE, low.point)
  const frame1 = resolveProbePoint(PROBE, high.point)
  if (!frame0.ok || !frame1.ok) throw new Error('resolve failed')
  const exactActual1 = proveBrowserDisplayedFrame({
    mediaTimeSeconds: 12_500 / 300_000,
    hasFrameCallback: true,
    timeBase: TB,
    mapping: frame1.mapping,
  })
  assert.deepEqual(exactActual1, { ok: true, actualPts: 12_500 })
  const actual0 = proveBrowserDisplayedFrame({
    mediaTimeSeconds: 0,
    hasFrameCallback: true,
    timeBase: TB,
    mapping: frame0.mapping,
  })
  assert.deepEqual(actual0, { ok: true, actualPts: 0 })
  // Chromium rVFC 以微秒精度报告 12500/300000 为 0.041667；唯一落在帧 1 且误差 0.333µs，允许证明。
  const actual1Rounded = proveBrowserDisplayedFrame({
    mediaTimeSeconds: 0.041667,
    hasFrameCallback: true,
    timeBase: TB,
    mapping: frame1.mapping,
  })
  assert.deepEqual(actual1Rounded, { ok: true, actualPts: 12_500 })
  const mismatch = proveBrowserDisplayedFrame({
    mediaTimeSeconds: 0,
    hasFrameCallback: true,
    timeBase: TB,
    mapping: frame1.mapping,
  })
  assert.equal(mismatch.ok, false)
  if (!mismatch.ok) assert.equal(mismatch.code, 'BROWSER_FRAME_MISMATCH')
  const noCallback = proveBrowserDisplayedFrame({
    mediaTimeSeconds: 0,
    hasFrameCallback: false,
    timeBase: TB,
    mapping: frame0.mapping,
  })
  assert.equal(noCallback.ok, false)
  if (!noCallback.ok) assert.equal(noCallback.code, 'BROWSER_FRAME_UNPROVEN')
  const nullTime = proveBrowserDisplayedFrame({
    mediaTimeSeconds: null,
    hasFrameCallback: true,
    timeBase: TB,
    mapping: frame0.mapping,
  })
  assert.equal(nullTime.ok, false)
  const ambiguous = reconstructPtsFromMediaTime(41.665 / 1000, TB)
  assert.equal(ambiguous.ok, false)
  if (!ambiguous.ok) assert.match(ambiguous.message, /不取整猜帧/u)
  const notFinite = reconstructPtsFromMediaTime(Number.NaN, TB)
  assert.equal(notFinite.ok, false)
})

test('旋转展示尺寸与截图长边 1280 只按展示后的宽高缩放', () => {
  assert.deepEqual(displayDimensions(1920, 1080, 90), { displayWidth: 1080, displayHeight: 1920 })
  assert.deepEqual(displayDimensions(1920, 1080, 180), { displayWidth: 1920, displayHeight: 1080 })
  assert.deepEqual(screenshotDimensions(1920, 1080, 0), { width: 1280, height: 720 })
  assert.deepEqual(screenshotDimensions(1080, 1920, 0), { width: 720, height: 1280 })
  const rotated = displayDimensions(1920, 1080, 90)
  assert.deepEqual(screenshotDimensions(rotated.displayWidth, rotated.displayHeight, 0), {
    width: 720,
    height: 1280,
  })
  assert.deepEqual(screenshotDimensions(640, 360, 0), { width: 640, height: 360 })
  const normalized = normalizeGenericAttachment(3840, 2160)
  assert.deepEqual(normalized.original, { width: 3840, height: 2160 })
  assert.deepEqual(normalized.normalized, { width: 1920, height: 1080 })
  assert.equal(normalized.maxLongEdge, 1920)
})

test('附件标记、标签两位小数、与截图/通用图区分、上限与静态校验', () => {
  const marker = frameMarker(1, '0.042', 'astv_1')
  assert.equal(marker, '[cy-frame seq=1 seconds=0.042 version=astv_1]')
  assert.deepEqual(parseFrameMarker(marker), { sequence: 1, savedSeconds: '0.042', versionId: 'astv_1' })
  assert.equal(formatAttachmentSeconds('0.042'), '0.04')
  assert.equal(formatAttachmentSeconds('0.045'), '0.05')
  assert.equal(attachmentLabel('0.042', 'clip.mp4'), '0.04s · clip.mp4')
  assert.equal(parseFrameMarker('[cy-frame seq=0 seconds=0.042 version=astv_1]'), undefined)
  assert.equal(parseFrameMarker('[cy-frame seq=1 seconds=0.042 version=../x]'), undefined)
  assert.equal(sniffStaticImageType(pngBytes()), 'image/png')
  assert.equal(sniffStaticImageType(jpegBytes()), 'image/jpeg')
  assert.equal(sniffStaticImageType(webpBytes()), 'image/webp')
  assert.equal(sniffStaticImageType(new Uint8Array([1, 2, 3])), undefined)

  const rejected = validateStaticAttachmentCandidate({
    fileName: 'empty.png',
    declaredType: 'image/png',
    bytes: new Uint8Array(0),
    width: 10,
    height: 10,
  })
  assert.equal(rejected.ok, false)
  if (!rejected.ok) assert.equal(rejected.code, 'EMPTY_IMAGE')
  const wrongMagic = validateStaticAttachmentCandidate({
    fileName: 'fake.png',
    declaredType: 'image/png',
    bytes: jpegBytes(),
    width: 10,
    height: 10,
  })
  assert.equal(wrongMagic.ok, false)
  if (!wrongMagic.ok) assert.equal(wrongMagic.code, 'STATIC_TYPE_UNSUPPORTED')
  const tooHeavy = validateStaticAttachmentCandidate({
    fileName: 'huge.png',
    declaredType: 'image/png',
    bytes: pngBytes(16),
    width: 8000,
    height: 4000,
  })
  assert.equal(tooHeavy.ok, false)
  if (!tooHeavy.ok) assert.equal(tooHeavy.code, 'TOO_MANY_PIXELS')
  const oversized = validateStaticAttachmentCandidate({
    fileName: 'big.png',
    declaredType: 'image/png',
    bytes: pngBytes(MAX_STUDIO_ATTACHMENT_BYTES + 1),
    width: 10,
    height: 10,
  })
  assert.equal(oversized.ok, false)
  if (!oversized.ok) assert.equal(oversized.code, 'ATTACHMENT_SIZE_INVALID')
})

test('静态图插到当前帧前重排，移除当前帧同步删标记，第四张与重复序拒绝', () => {
  assertAttachmentStatePolicy()
})

test('任务体携带版本/请求点/映射/附图标记，上传续传按缺失分片与相同 uploadId', async () => {
  assertJobBodyPolicy()
})

test('API 解析器只接受明确形状并保留校验/登记/用量字段', () => {
  assertApiParserPolicy()
})
