import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { syntheticSpeechWav } from './book-studio-fixture.mts'

function decode(file: URL, args: string[]) {
  return execFileSync(
    'ffmpeg',
    [
      '-loglevel',
      'error',
      '-xerror',
      '-protocol_whitelist',
      'file',
      '-i',
      fileURLToPath(file),
      ...args,
      'pipe:1',
    ],
    { timeout: 30000, maxBuffer: 8_000_000 },
  )
}
function checkVoice(file: URL) {
  const pcm = decode(file, ['-vn', '-ar', '16000', '-ac', '1', '-f', 's16le'])
  const source = syntheticSpeechWav().subarray(44)
  assert.ok(Math.abs(pcm.length - source.length) < 1100)
  for (const offset of [3200, 128000, 250000]) {
    let error = 0
    for (let i = offset; i < offset + 8000; i += 2)
      error += Math.abs(source.readInt16LE(i) * Math.SQRT1_2 - pcm.readInt16LE(i))
    assert.ok(error / 4000 < 220, '原声波形偏差')
  }
}
export function checkFilm(file: URL, pages: number[]) {
  checkVoice(file)
  const frames = [0, 62, 63, 125, 126, 188, 189, 251]
  const filter = frames.map((n) => 'eq(n\\,' + n + ')').join('+')
  const pixels = decode(file, [
    '-vf',
    'select=' + filter + ',scale=324:576',
    '-fps_mode',
    'passthrough',
    '-pix_fmt',
    'rgb24',
    '-f',
    'rawvideo',
  ])
  const size = 324 * 576 * 3
  assert.equal(pixels.length, size * frames.length)
  for (const [index, n] of frames.entries()) {
    const frame = pixels.subarray(index * size, (index + 1) * size)
    const channel = (x: number, y: number, c: number) => frame[3 * (324 * y + x) + c]!
    assert.ok(channel(14, 14, n < 63 ? 0 : 1) > 210, '镜内时钟 ' + n)
    assert.ok(channel(309, 560, 2) > 210, '字幕时钟 ' + n)
    assert.ok(
      Math.abs(channel(30, 245, 0) - pages[Math.floor(n / 63)]! * 30) < 12,
      '书页颜色与回放页码不符 ' + n,
    )
    checkGlyph(channel, n)
  }
}
function checkGlyph(channel: (x: number, y: number, c: number) => number, n: number) {
  let cyan = 0,
    white = 0
  for (let x = 45; x < 279; x++)
    for (let y = 209; y < 300; y++) {
      if (channel(x, y, 0) < 40 && channel(x, y, 1) > 130 && channel(x, y, 2) > 170) cyan++
      if (channel(x, y, 0) > 230 && channel(x, y, 1) > 230 && channel(x, y, 2) > 230) white++
    }
  assert.ok(cyan > 9500, '缺少书页色块 ' + n)
  assert.ok(white > 450, '缺少书页字符 ' + n)
}
