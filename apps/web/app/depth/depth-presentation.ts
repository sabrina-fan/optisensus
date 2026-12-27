import type { PreviewSourceInfo } from '../../lib/preview-model.ts'

type Box = { start: number; end: number; type: string }
const maxFrames = 72000

function header(view: DataView, start: number, end: number) {
  const length = view.getUint32(start)
  const type = String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + start + 4, 4))
  const size = length === 1 ? Number(view.getBigUint64(start + 8)) : length || end - start
  const payload = start + (length === 1 ? 16 : 8)
  if (size > end - start || start + size < payload) throw Error('视频时间表边界异常')
  return { type, start: payload, end: start + size }
}

// 只读元数据，不复制媒体数据区或解析压缩码流。
async function* metadata(blob: Blob, type: string) {
  let budget = 8 * 1024 * 1024
  let offset = 0
  for (let n = 0; n < 16384 && offset + 8 <= blob.size; n++) {
    const bytes = await blob.slice(offset, offset + 16).arrayBuffer()
    const box = header(new DataView(bytes), 0, blob.size - offset)
    if (box.type === type) {
      budget -= box.end - box.start
      if (budget < 0) throw Error('视频索引超限')
      yield new DataView(await blob.slice(offset + box.start, offset + box.end).arrayBuffer())
    }
    offset += box.end
  }
  if (offset < blob.size) throw Error('视频分段过多')
}

function children(view: DataView, parent: Pick<Box, 'start' | 'end'>, type: string) {
  const found: Box[] = []
  let offset = parent.start
  for (let n = 0; n < 1024 && offset + 8 <= parent.end; n++) {
    const box = header(view, offset, parent.end)
    if (box.type === type) found.push(box)
    offset = box.end
  }
  return found
}

function only(view: DataView, parent: Box, type: string) {
  const boxes = children(view, parent, type)
  if (boxes.length !== 1) throw Error('缺少唯一的视频时间表')
  return boxes[0]!
}

function videoTrack(view: DataView) {
  const tracks = children(view, { start: 0, end: view.byteLength }, 'trak')
  const videos = tracks.filter((track) => {
    const media = only(view, track, 'mdia')
    const handler = only(view, media, 'hdlr')
    return view.getUint32(handler.start + 8) === 0x76696465 // vide
  })
  return videos.length === 1 ? videos[0] : undefined
}

// 解码时间累加 stts，B 帧的呈现时间再加 ctts 偏移，最后按呈现顺序排列。
function runs(view: DataView, box: Box) {
  const version = view.getUint8(box.start)
  const count = view.getUint32(box.start + 4)
  if (version > 1 || count > maxFrames || box.start + 8 + 8 * count > box.end) throw Error('视频时间表超限')
  const result: number[] = []
  for (let i = 0; i < count; i++) {
    const pos = box.start + 8 + i * 8
    const repeats = view.getUint32(pos)
    const value = version === 1 ? view.getInt32(pos + 4) : view.getUint32(pos + 4)
    if (!repeats || repeats > maxFrames - result.length) throw Error('视频帧数异常')
    for (let j = 0; j < repeats; j++) result.push(value)
  }
  return result
}

type Samples = { pts: number[]; end: number }
function appendRun(view: DataView, box: Box, defaultDuration: number, samples: Samples) {
  const flags = view.getUint32(box.start)
  const count = view.getUint32(box.start + 4)
  if (count > maxFrames - samples.pts.length) throw Error('视频帧数超限')
  let pos = box.start + 8 + (flags & 1 ? 4 : 0) + (flags & 4 ? 4 : 0)
  const size = [0x100, 0x200, 0x400, 0x800].filter((flag) => flags & flag).length * 4
  if (pos + count * size > box.end) throw Error('视频分段不完整')
  for (let i = 0; i < count; i++) {
    const duration = flags & 0x100 ? view.getUint32(pos) : defaultDuration
    pos += size
    const offset = flags & 0x800 ? compositionOffset(view, pos - 4, flags >>> 24) : 0
    samples.pts.push(samples.end + offset)
    samples.end += duration
  }
}

function compositionOffset(view: DataView, pos: number, version: number) {
  return version === 1 ? view.getInt32(pos) : view.getUint32(pos)
}

function appendTrack(view: DataView, track: Box, id: number, fallback: number, samples: Samples) {
  const header = only(view, track, 'tfhd')
  const flags = view.getUint32(header.start)
  if (view.getUint32(header.start + 4) !== id) return
  const pos = header.start + 8 + (flags & 1 ? 8 : 0) + (flags & 2 ? 4 : 0)
  const duration = flags & 8 ? view.getUint32(pos) : fallback
  const clock = children(view, track, 'tfdt')[0]
  if (clock) {
    const time =
      view.getUint8(clock.start) === 1
        ? Number(view.getBigUint64(clock.start + 4))
        : view.getUint32(clock.start + 4)
    if (!Number.isSafeInteger(time)) throw Error('视频分段时间戳异常')
    samples.end = time
  }
  for (const run of children(view, track, 'trun')) appendRun(view, run, duration, samples)
}

async function fragments(blob: Blob, view: DataView, track: Box) {
  const head = only(view, track, 'tkhd')
  const id = view.getUint32(head.start + (view.getUint8(head.start) === 1 ? 20 : 12))
  const extend = only(view, { type: 'moov', start: 0, end: view.byteLength }, 'mvex')
  const defaults = children(view, extend, 'trex').find((b) => view.getUint32(b.start + 4) === id)
  const fallback = defaults ? view.getUint32(defaults.start + 12) : 0
  const samples: Samples = { pts: [], end: 0 }
  for await (const part of metadata(blob, 'moof')) {
    for (const traf of children(part, { start: 0, end: part.byteLength }, 'traf'))
      appendTrack(part, traf, id, fallback, samples)
  }
  return samples
}

function regular(view: DataView, table: Box, durations: number[]) {
  const composition = children(view, table, 'ctts')[0]
  const offsets = composition ? runs(view, composition) : undefined
  if (offsets && offsets.length !== durations.length) return
  let end = 0
  const pts = durations.map((duration, i) => {
    const timestamp = end + (offsets?.[i] ?? 0)
    end += duration
    return timestamp
  })
  return { pts, end }
}

async function presentation(blob: Blob, view: DataView, track: Box, source: PreviewSourceInfo) {
  const media = only(view, track, 'mdia')
  const mdhd = only(view, media, 'mdhd')
  const scale = view.getUint32(mdhd.start + (view.getUint8(mdhd.start) === 1 ? 20 : 12))
  const table = only(view, only(view, media, 'minf'), 'stbl')
  const durations = runs(view, only(view, table, 'stts'))
  const samples = durations.length ? regular(view, table, durations) : await fragments(blob, view, track)
  if (!scale || !samples || samples.pts.length < 2) return
  const { pts, end } = samples
  pts.sort((a, b) => a - b)
  const start = pts[0]!
  const relative = pts.map((p) => p - start)
  if (relative.some((p, i) => p >= end || (i > 0 && p <= relative[i - 1]!))) return
  if (
    BigInt(end) * BigInt(source.timeBaseDenominator) !==
    BigInt(source.durationPts) * BigInt(source.timeBaseNumerator) * BigInt(scale)
  )
    return
  return { pts: relative, end, scale }
}

export async function presentationClock(blob: Blob, source: PreviewSourceInfo) {
  const { firstPts, timeBaseNumerator: num, timeBaseDenominator: den } = source
  if (!Number.isSafeInteger(firstPts) || !Number.isSafeInteger(firstPts * num))
    throw Error('无法核实原片起点')
  const origin = (firstPts * num) / den
  const view = (await metadata(blob, 'moov').next()).value
  const media = view && videoTrack(view)
  const index = view && media ? await presentation(blob, view, media, source) : undefined
  return { origin, num, den, index }
}

export type PresentationClock = Awaited<ReturnType<typeof presentationClock>>

export function seekPoint(clock: PresentationClock, frame: number) {
  const { index, origin, num, den } = clock
  if (index) {
    const { pts, scale, end } = index
    const tick = frame * scale
    let lo = 0,
      hi = pts.length
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1
      if (pts[mid]! * 30 <= tick) lo = mid
      else hi = mid
    }
    const start = pts[lo]!
    const next = pts[lo + 1] ?? end
    return {
      time: origin + (start + next) / (2 * scale),
      pts: Math.round((origin + start / scale) * 1e6),
      exact: true,
    }
  }
  // 分片容器可能没有 stts。以有理时间基求不晚于工作帧的源刻度，避免 currentTime 在微秒边界截到前一帧。
  const ticks = (BigInt(frame) * BigInt(den)) / (30n * BigInt(num))
  const start = origin + (Number(ticks) * num) / den
  const pts = Math.round(start * 1e6)
  return {
    time: Math.max(start + Math.min(num / (2 * den), 0.0001), (pts + 0.25) / 1e6),
    pts,
    exact: frame === 0,
  }
}
