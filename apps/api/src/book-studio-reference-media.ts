import type { BookStudioRuntime, ServiceScope } from './book-studio-runtime.js'
import { sha256Hex } from './book-http-support.js'
import type { VersionLinkRecord } from './asset-records.js'
import { mapPreviewTime, previewDurationSeconds } from './mp-003-preview.js'
import { BookError } from './books/errors.js'
import type { Part } from './books/studio-reference.js'
import { parseImageInfo } from './frame-image-info.js'

function mediaFailure(): never {
  throw new BookError('BOOK_RENDER_FAILED', '参考视频取帧失败，请确认素材可播放并重试。')
}
function moments(duration: number) {
  if (!Number.isFinite(duration) || duration <= 2)
    throw new BookError('INVALID_BOOK_INPUT', '请选择超过 2 秒的参考视频。')
  const gap = Math.min(duration / 8, 0.4)
  const start = Math.max(duration * 0.52, 3 * gap)
  return [0, gap, 2 * gap, start, start + gap, Math.min(duration - 0.05, start + 2 * gap)]
}
export async function referenceFrames(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  projectId: string,
  link: VersionLinkRecord,
  styleId?: string,
) {
  const media = runtime.referenceMedia
  const context = { ...scope, projectId }
  const probe = await media.probe(context, link)
  const length = previewDurationSeconds(probe)
  if (!length) mediaFailure()
  const duration = Number(length.n) / Number(length.d)
  const times = styleId ? styleTimes(duration) : moments(duration)
  const width = styleId ? 400 : 480
  const parts: Part[] = []
  for (const [index, t] of times.entries()) {
    const mapped = mapPreviewTime(
      probe,
      Math.max(0, t)
        .toFixed(9)
        .replace(/\.?0+$/u, ''),
    )
    if (!mapped.ok) mediaFailure()
    const { requestedSeconds, pointSeconds, selection } = mapped
    const frame = await media.extractFrame(context, link, probe, {
      index,
      fraction: t / duration,
      requestedSeconds,
      pointSeconds,
      selection,
    })
    const sample = await verifiedJpeg(runtime, scope, frame, width)
    parts.push(
      { type: 'text', text: styleId ? styleId + ' ' + seconds(t) + 's' : '参考视频 ' + seconds(t) + ' 秒' },
      { type: 'image_asset', sample },
    )
  }
  return { parts, times }
}

function styleTimes(duration: number) {
  const second = duration * 0.45
  return [0, 0.4, 0.8, second, second + 0.4, second + 0.8].map((t) => Math.min(t, duration - 0.08))
}
function seconds(t: number) {
  // 两位小数恰好居中时取偶数，与原时间标签一致。
  return ((Math.abs(t) * 8) % 4 === 1 ? Math.trunc(t * 100) / 100 : t).toFixed(2)
}

async function verifiedJpeg(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  frame: import('./reference-proposals/types.js').ReferenceFrame,
  width: 400 | 480,
) {
  const bytes = await runtime.platform.downloadTransfer(
    runtime.callerOf(scope),
    frame.versionId,
    8 * 1024 * 1024,
  )
  const parsed = parseImageInfo(bytes)
  if (
    !parsed.ok ||
    parsed.info.format !== 'jpeg' ||
    frame.output.width !== parsed.info.width ||
    frame.output.height !== parsed.info.height ||
    frame.output.sha256 !== sha256Hex(bytes) ||
    frame.output.byteSize !== bytes.length
  )
    mediaFailure()
  const mediaType = 'image/jpeg'
  if (parsed.info.width === width && parsed.info.height % 2 === 0)
    return { assetVersionId: frame.versionId, digest: frame.output.sha256, mediaType }
  return scaledSample(runtime, scope, bytes, width)
}
async function scaledSample(
  runtime: BookStudioRuntime,
  scope: ServiceScope,
  bytes: Buffer,
  width: 400 | 480,
) {
  const mediaType = 'image/jpeg'
  const jpeg = await runtime.renderer.resizeReference(bytes, width)
  const scaled = parseImageInfo(jpeg)
  if (
    !scaled.ok ||
    scaled.info.format !== 'jpeg' ||
    scaled.info.width !== width ||
    scaled.info.height % 2 !== 0
  )
    mediaFailure()
  const asset = await runtime.platform.upload(runtime.callerOf(scope), {
    bytes: jpeg,
    contentType: mediaType,
    fileName: 'book-frame-' + width + '.jpg',
    retentionClass: 'result',
  })
  return { assetVersionId: asset.versionId, digest: sha256Hex(jpeg), mediaType }
}
