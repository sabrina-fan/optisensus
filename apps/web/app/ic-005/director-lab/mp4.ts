// 单路 AVC，无音轨、无 B 帧。编码输出按展示顺序组成一个连续的 mdat 块。
type Bytes = Uint8Array<ArrayBuffer>
type Track = { width: number; height: number; fps: number; config: Bytes; samples: Bytes[]; sync: number[] }
const text = (s: string) => new TextEncoder().encode(s)
const empty = (n: number) => new Uint8Array(n)
function join(parts: Bytes[]) {
  const out = empty(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const p of parts) {
    out.set(p, offset)
    offset += p.length
  }
  return out
}
function words(...values: number[]) {
  const b = empty(4 * values.length)
  const view = new DataView(b.buffer)
  values.forEach((value, i) => view.setUint32(i * 4, value))
  return b
}
function box(tag: string, ...parts: Bytes[]) {
  return join([words(8 + parts.reduce((n, p) => n + p.length, 0)), text(tag), ...parts])
}
const matrix = words(65536, 0, 0, 0, 65536, 0, 0, 0, 0x40000000)
function videoEntry(t: Track) {
  return box(
    'avc1',
    words(0, 1),
    empty(16),
    words(t.width * 65536 + t.height, 72 * 65536, 72 * 65536, 0),
    new Uint8Array([0, 1]),
    empty(32),
    words(0x0018ffff),
    box('avcC', t.config),
  )
}

function sampleTable(t: Track, offset: number) {
  const count = t.samples.length
  return box(
    'stbl',
    box('stsd', words(0, 1), videoEntry(t)),
    box('stts', words(0, 1, count, 1)),
    box('stss', words(0, t.sync.length, ...t.sync)),
    box('stsc', words(0, 1, 1, count, 1)),
    box('stsz', words(0, 0, count, ...t.samples.map((s) => s.length))),
    box('stco', words(0, 1, offset)),
  )
}

export function makeMp4(t: Track) {
  if (!t.config.length || !t.samples.length || t.sync[0] !== 1) throw new Error('视频缺少首帧或编码配置')
  const ft = box('ftyp', text('isom'), words(512), text('isomiso2avc1mp41'))
  const duration = t.samples.length
  const timing = words(0, 0, 0, t.fps, duration)
  const header = box('mvhd', timing, words(65536, 0x01000000, 0, 0), matrix, empty(24), words(2))
  const track = box(
    'tkhd',
    words(7, 0, 0, 1, 0, duration),
    empty(16),
    matrix,
    words(t.width * 65536, t.height * 65536),
  )
  const handler = box('hdlr', words(0, 0), text('vide'), empty(12), text('Video\0'))
  const data = box('dinf', box('dref', words(0, 1), box('url ', words(1))))
  const info = box('minf', box('vmhd', words(1, 0, 0)), data, sampleTable(t, ft.length + 8))
  const media = box('mdia', box('mdhd', timing, words(0x55c40000)), handler, info)
  const movie = box('moov', header, box('trak', track, media))
  const size = t.samples.reduce((n, s) => n + s.length, 8)
  return new Blob([ft, words(size), text('mdat'), ...t.samples, movie], { type: 'video/mp4' })
}
