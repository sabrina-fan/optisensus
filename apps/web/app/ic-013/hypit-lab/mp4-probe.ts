export type Mp4ProbeInfo = {
  durationSeconds: number
  width: number
  height: number
  frameRate: number
  hasAudio: boolean
  codecs: string[]
  sizeBytes: number
}

export type Mp4ProbeResult =
  | { ok: true; info: Mp4ProbeInfo }
  | { ok: false; diagnostic: { code: 'MEDIA_INVALID'; message: string } }

type Box = { type: string; contentStart: number; end: number }

type TrackData = {
  handler: string
  width: number
  height: number
  timescale: number
  samples: number
  totalDelta: number
  codec: string
}

class Mp4ParseError extends Error {}

function mp4Fail(message: string): never {
  throw new Mp4ParseError(message)
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000
}

function readU32(view: DataView, offset: number): number {
  if (offset < 0 || offset + 4 > view.byteLength) mp4Fail('MP4 字段越界')
  return view.getUint32(offset)
}

function readU64(view: DataView, offset: number): number {
  const high = readU32(view, offset)
  const low = readU32(view, offset + 4)
  return high * 4294967296 + low
}

function fourcc(view: DataView, offset: number): string {
  if (offset < 0 || offset + 4 > view.byteLength) mp4Fail('MP4 字段越界')
  let text = ''
  for (let index = 0; index < 4; index += 1) text += String.fromCharCode(view.getUint8(offset + index))
  return text
}

function resolveBoxSize(
  view: DataView,
  offset: number,
  end: number,
  size32: number,
): { header: number; size: number } {
  if (size32 === 1) return { header: 16, size: readU64(view, offset + 8) }
  if (size32 === 0) return { header: 8, size: end - offset }
  return { header: 8, size: size32 }
}

function readBoxes(view: DataView, start: number, end: number): Box[] {
  if (start < 0 || end > view.byteLength || start > end) mp4Fail('MP4 盒子范围不合法')
  const boxes: Box[] = []
  let offset = start
  while (offset + 8 <= end) {
    const size32 = readU32(view, offset)
    const type = fourcc(view, offset + 4)
    const span = resolveBoxSize(view, offset, end, size32)
    if (!Number.isFinite(span.size) || span.size < span.header) mp4Fail(`MP4 盒子长度不合法：${type}`)
    if (offset + span.size > end) mp4Fail(`MP4 盒子越界：${type}`)
    boxes.push({ type, contentStart: offset + span.header, end: offset + span.size })
    offset += span.size
  }
  return boxes
}

function requireBox(boxes: readonly Box[], type: string, label: string): Box {
  const box = boxes.find((item) => item.type === type)
  if (box === undefined) mp4Fail(`MP4 缺少 ${label} 盒子`)
  return box
}

function readTiming(view: DataView, contentStart: number): { timescale: number; duration: number } {
  const version = view.getUint8(contentStart)
  if (version === 0) {
    return { timescale: readU32(view, contentStart + 12), duration: readU32(view, contentStart + 16) }
  }
  if (version === 1) {
    return { timescale: readU32(view, contentStart + 20), duration: readU64(view, contentStart + 24) }
  }
  return mp4Fail('MP4 时长字段版本不支持')
}

function readStts(view: DataView, box: Box): { samples: number; totalDelta: number } {
  const entryCount = readU32(view, box.contentStart + 4)
  let samples = 0
  let totalDelta = 0
  for (let index = 0; index < entryCount; index += 1) {
    const base = box.contentStart + 8 + index * 8
    const count = readU32(view, base)
    const delta = readU32(view, base + 4)
    samples += count
    totalDelta += count * delta
  }
  return { samples, totalDelta }
}

function readTrackSize(view: DataView, box: Box): { width: number; height: number } {
  const version = view.getUint8(box.contentStart)
  if (version !== 0 && version !== 1) return mp4Fail('MP4 轨道头版本不支持')
  const base = box.contentStart + (version === 0 ? 76 : 88)
  return { width: readU32(view, base) / 65536, height: readU32(view, base + 4) / 65536 }
}

function readCodec(view: DataView, stsd: Box): string {
  const entryCount = readU32(view, stsd.contentStart + 4)
  if (entryCount < 1) mp4Fail('MP4 缺少编码条目')
  return fourcc(view, stsd.contentStart + 12)
}

function parseTrack(view: DataView, trak: Box): TrackData {
  const boxes = readBoxes(view, trak.contentStart, trak.end)
  const tkhd = requireBox(boxes, 'tkhd', 'tkhd')
  const mdia = requireBox(boxes, 'mdia', 'mdia')
  const mdiaBoxes = readBoxes(view, mdia.contentStart, mdia.end)
  const mdhd = requireBox(mdiaBoxes, 'mdhd', 'mdhd')
  const hdlr = requireBox(mdiaBoxes, 'hdlr', 'hdlr')
  const minf = requireBox(mdiaBoxes, 'minf', 'minf')
  const stbl = requireBox(readBoxes(view, minf.contentStart, minf.end), 'stbl', 'stbl')
  const stblBoxes = readBoxes(view, stbl.contentStart, stbl.end)
  const timing = readTiming(view, mdhd.contentStart)
  const stts = readStts(view, requireBox(stblBoxes, 'stts', 'stts'))
  const size = readTrackSize(view, tkhd)
  return {
    handler: fourcc(view, hdlr.contentStart + 8),
    width: size.width,
    height: size.height,
    timescale: timing.timescale,
    samples: stts.samples,
    totalDelta: stts.totalDelta,
    codec: readCodec(view, requireBox(stblBoxes, 'stsd', 'stsd')),
  }
}

function videoFrameRate(video: TrackData): number {
  if (video.timescale <= 0 || video.totalDelta <= 0) return 0
  return round3((video.samples * video.timescale) / video.totalDelta)
}

function parseMp4(bytes: Uint8Array): Mp4ProbeInfo {
  if (bytes.length < 16) mp4Fail('MP4 文件过短')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const root = readBoxes(view, 0, view.byteLength)
  const moov = requireBox(root, 'moov', 'moov')
  const boxes = readBoxes(view, moov.contentStart, moov.end)
  const movie = readTiming(view, requireBox(boxes, 'mvhd', 'mvhd').contentStart)
  const tracks = boxes.filter((box) => box.type === 'trak').map((box) => parseTrack(view, box))
  const video = tracks.find((track) => track.handler === 'vide')
  if (video === undefined || movie.timescale <= 0 || movie.duration <= 0) mp4Fail('媒体不含有效的视频流')
  const frameRate = videoFrameRate(video)
  if (video.width <= 0 || video.height <= 0 || frameRate <= 0) mp4Fail('媒体视频流参数不完整')
  return {
    durationSeconds: round3(movie.duration / movie.timescale),
    width: round3(video.width),
    height: round3(video.height),
    frameRate,
    hasAudio: tracks.some((track) => track.handler === 'soun'),
    codecs: [...new Set(tracks.map((track) => track.codec))],
    sizeBytes: bytes.length,
  }
}

export function probeMp4(bytes: Uint8Array): Mp4ProbeResult {
  try {
    return { ok: true, info: parseMp4(bytes) }
  } catch (error) {
    const message = error instanceof Mp4ParseError ? error.message : '媒体探测失败'
    return { ok: false, diagnostic: { code: 'MEDIA_INVALID', message } }
  }
}
