import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { renderTilePage, type Spec } from '../src/hypit/assistant-tiles.ts'

const docker = { skip: process.env.OPTISENSUS_RENDER_SANDBOX_TEST_DOCKER !== '1', timeout: 90000 }
const spec: Spec = {
  startSec: 0,
  frames: 200,
  everyFrame: false,
  columns: 2,
  rows: 3,
  cell: 160,
  labelTime: true,
}
const clock = {
  firstPts: -1000,
  durationPts: 5000,
  timeBaseNumerator: 1,
  timeBaseDenominator: 1000,
  endConfirmed: true,
}

function jpeg(color: string) {
  return execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-nostdin',
      '-f',
      'lavfi',
      '-i',
      'color=' + color + ':s=160x90',
      '-frames:v',
      '1',
      '-c:v',
      'mjpeg',
      '-f',
      'image2pipe',
      'pipe:1',
    ],
    { timeout: 5000 },
  )
}
function decode(bytes: Buffer) {
  return execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-nostdin',
      '-f',
      'mjpeg',
      '-i',
      'pipe:0',
      '-frames:v',
      '1',
      '-pix_fmt',
      'rgb24',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { input: bytes, timeout: 5000, maxBuffer: 12 * 1024 * 1024 },
  )
}
function frame(frameNumber: number, jpeg: Buffer) {
  const pts = clock.firstPts + frameNumber * 40
  return { frameNumber, pts, endPts: pts + 40, jpeg }
}

test('宫格拒绝空页、越界、乱序、错帧和非 JPEG，不回显输入', async () => {
  const data = Buffer.from('/unsafe/example.mp4')
  const a = frame(1, data)
  for (const frames of [
    [],
    [a, frame(0, data)],
    [a, { ...a, pts: 0 }],
    [{ ...a, pts: 9999 }],
    [a],
    Array.from({ length: 7 }, () => a),
  ]) {
    await assert.rejects(renderTilePage({ spec, clock, frames }), (e: unknown) => {
      assert.ok(e instanceof Error && 'code' in e)
      assert.match(e.message, /^TILE_[A-Z_]+$/u)
      assert.equal(e.code, e.message)
      return true
    })
  }
})
test('拒绝本机回退、超边长与超像素预算', async (t) => {
  const jpg = jpeg('red')
  const frames = Array.from({ length: 100 }, (_, i) => frame(i, jpg))
  const driver = process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER
  t.after(() => {
    if (driver === undefined) delete process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER
    else process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = driver
  })
  process.env.OPTISENSUS_RENDER_SANDBOX_DRIVER = 'local'
  await assert.rejects(renderTilePage({ spec, clock, frames: [frames[0]!] }))
  for (const cell of [1080, 800]) {
    await assert.rejects(renderTilePage({ spec: { ...spec, columns: 10, rows: 10, cell }, clock, frames }), {
      code: 'TILE_PAGE_LIMIT',
    })
  }
})

test('无网 Linux 排版实测，重复命中逐格保留，末行补空，标签关闭', docker, async () => {
  const red = frame(19, jpeg('red'))
  const blue = frame(20, jpeg('blue'))
  const sheet = await renderTilePage({ spec: { ...spec, labelTime: false }, clock, frames: [red, red, blue] })
  assert.equal(sheet.width, 320)
  assert.equal(sheet.height, 180)
  const rgb = decode(sheet.bytes)
  assert.equal(rgb.length, 320 * 180 * 3)
  const pixel = (x: number, y: number) => [...rgb.subarray((y * 320 + x) * 3, (y * 320 + x) * 3 + 3)]
  for (const x of [80, 240]) assert.ok(pixel(x, 45)[0]! > 230)
  assert.ok(pixel(80, 135)[2]! > 230)
  assert.ok(
    pixel(240, 135).every((channel) => channel < 60),
    String(pixel(240, 135)),
  )
})
test('实际标签分别来自相对 PTS 与帧号，改变原点不改变图像', docker, async () => {
  const jpg = jpeg('black')
  const a = frame(19, jpg)
  const args = { clock, spec: { ...spec, columns: 1 }, frames: [a] }
  const page = await renderTilePage(args)
  const shifted = await renderTilePage({
    ...args,
    clock: { ...clock, firstPts: 0 },
    frames: [{ ...a, pts: 760, endPts: 800 }],
  })
  assert.deepEqual(page.bytes, shifted.bytes)
  const time = await renderTilePage({ ...args, frames: [{ ...a, pts: -40, endPts: 0 }] })
  const index = await renderTilePage({ ...args, frames: [{ ...a, frameNumber: 20 }] })
  const image = decode(page.bytes)
  assert.ok(page.height > 90)
  const cut = 160 * 3 * 106
  assert.notDeepEqual(image.subarray(0, cut), decode(time.bytes).subarray(0, cut))
  assert.notDeepEqual(image.subarray(cut), decode(index.bytes).subarray(cut))
})
test('10×10 带标签满页与只剩一格的末页均可独立解码', docker, async () => {
  const jpg = jpeg('green')
  const frames = Array.from({ length: 100 }, (_, i) => frame(i, jpg))
  const options = { ...spec, columns: 10, rows: 10, cell: 120, everyFrame: true }
  const full = await renderTilePage({ spec: options, clock, frames })
  const last = await renderTilePage({ spec: options, clock, frames: [frame(100, jpg)] })
  assert.equal(full.width, 1200)
  assert.equal(last.width, 1200)
  assert.equal(full.height, last.height * 10)
  assert.equal(decode(full.bytes).length, full.width * full.height * 3)
  assert.equal(decode(last.bytes).length, last.width * last.height * 3)
})

test('损坏 JPEG 在隔离解码阶段失败，不返回缺格页面', docker, async () => {
  const broken = jpeg('blue')
  const header = broken.indexOf(Buffer.from([0xff, 0xc0]))
  assert.ok(header > 0)
  // Keep dimensions and scan markers intact but invalidate the SOF component count.
  broken[header + 9] = 0
  const frames = [frame(0, jpeg('red')), frame(1, broken)]
  await assert.rejects(renderTilePage({ spec, clock, frames }), { code: 'TILE_RENDER_FAILED' })
})
