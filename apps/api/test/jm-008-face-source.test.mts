import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTestFlowContext, startApiHttpTestEnvironment } from './support/api-http-test-env.mts'
import {
  type ReferenceBase,
  referenceBodyOf,
  wardrobeReadGrant,
  referenceBase,
  createTourWithOutfits,
  extractWardrobe,
  sendReferenceUpload,
  syntheticVideo,
  sourceVersionIdOf,
  syntheticPng,
  uploadFirstSegmentBytes,
} from './support/jm-008-reference-http-flow.mts'
import { assertJmError, fetchGrant } from './support/jm-http-flow.mts'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { execFileSync } from 'node:child_process'
import { extractionOf, processedOf } from './support/jm-008-reference-http-assert.mts'
import { portraitRegion, shirtRegion } from '../src/jm/reference-policy-crop-face.ts'

test('JM-008 带看无框纯色视频拒绝人物取景和上衣提取，不留自动提取版本', async (t) => {
  const env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: 'JM-008 自动取景',
    partSizeBytes: 65536,
    media: true,
    models: true,
  })
  t.after(() => env.stop())
  const base = await referenceBase(createTestFlowContext(env), env, 'face-source')
  const bytes = syntheticVideo({ width: 720, height: 1280, seconds: 3, color: 'teal' })
  const task = await createTourWithOutfits(base)
  const person = await sendReferenceUpload(base, task.id, 'person', {
    expectedVersion: task.version,
    fileName: 'plain.mp4',
    contentType: 'video/mp4',
    bytes,
  })
  const other = await createTourWithOutfits(base)
  const bound = await uploadFirstSegmentBytes(base, other.id, {
    expectedVersion: other.version,
    fileName: 'first.mp4',
    bytes,
    probeWidth: 720,
    probeHeight: 1280,
  })
  assert.equal(bound.status, 200)
  base.mediaSimulator.setFrameFixture(sourceVersionIdOf(base), {
    bytes: syntheticPng(720, 1280, [0, 128, 128]),
    width: 720,
    height: 1280,
    contentType: 'image/png',
  })
  const wardrobe = await extractWardrobe(base, other.id, { expectedVersion: other.version + 1 })
  assert.deepEqual([person.response.status, wardrobe.status], [422, 422])
  assertJmError(person.response, base.group, 422, 'JM_REFERENCE_INVALID')
  assertJmError(wardrobe, base.group, 422, 'JM_WARDROBE_LOW_QUALITY')
  assert.equal(
    [...base.mediaSimulator.executions.values()].filter((x) => x.request.operation === 'media.frame').length,
    0,
  )
})

function illustration(centres: number[]) {
  const c = createCanvas(640, 960)
  const g = c.getContext('2d')
  g.fillStyle = '#787878'
  g.fillRect(0, 0, 640, 960)
  for (const x of centres) {
    function oval(center: [number, number], radii: [number, number], color: string, start = 0, end = 360) {
      g.beginPath()
      g.ellipse(...center, ...radii, 0, (start * Math.PI) / 180, (end * Math.PI) / 180)
      if (end === 360) {
        g.fillStyle = color
        g.fill()
      } else {
        g.strokeStyle = color
        g.lineWidth = 5
        g.stroke()
      }
    }
    g.fillStyle = '#145bab'
    g.fillRect(x - 134, 296, 268, 380)
    oval([x, 180], [87, 106], '#303030')
    oval([x, 180], [83, 102], '#cdcdcd')
    for (const eye of [x - 25, x + 25]) {
      oval([eye, 157], [18, 10], '#f5f5f5')
      oval([eye, 157], [7, 7], '#232323')
      oval([eye, 147], [20, 10], '#303030', 200, 340)
    }
    g.strokeStyle = '#727272'
    g.lineWidth = 4
    g.beginPath()
    g.moveTo(x, 167)
    g.lineTo(x - 8, 199)
    g.lineTo(x + 7, 199)
    g.stroke()
    oval([x, 218], [35, 20], '#303030', 10, 170)
  }
  return c.toBuffer('image/png')
}

function encode(frame: Buffer, delay = false) {
  return execFileSync(
    process.env.OPTISENSUS_RENDER_FFMPEG ?? 'ffmpeg',
    [
      '-v',
      'error',
      '-loop',
      '1',
      '-framerate',
      '12',
      '-i',
      'pipe:0',
      '-t',
      '3',
      '-an',
      '-vf',
      delay ? "gblur=sigma=2,drawbox=color=black:t=fill:enable='lt(t,1)'" : 'gblur=sigma=2',
      '-pix_fmt',
      'yuv420p',
      '-c:v',
      'libx264',
      '-movflags',
      'frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ],
    { input: frame, timeout: 15000 },
  )
}

test('JM-008 主脸取多帧包络，次脸面积超过六成拒绝，上衣必须单人且不能截掉躯干', () => {
  const size = { width: 640, height: 960 }
  const face = { x: 180, y: 180, width: 100, height: 100 }
  const first = { timeMs: 0, faces: [face, { ...face, width: 60 }] }
  const last = { timeMs: 100, faces: [{ ...face, x: 210 }] }
  assert.throws(() => portraitRegion([first, last], size), /正脸不足/)
  assert.throws(
    () => portraitRegion([first, last, { timeMs: 200, faces: [face, { ...face, width: 61 }] }], size),
    /多张/,
  )
  assert.deepEqual(portraitRegion([first, last, last], size), { x: 156, y: 132, width: 176, height: 156 })
  assert.equal(shirtRegion(first, size), null)
  assert.equal(shirtRegion(last, { ...size, height: 355 }), null)
  assert.deepEqual(shirtRegion(last, size), { x: 115, y: 274, width: 290, height: 171 })
})

async function checkPortrait(base: ReferenceBase, frame: Buffer) {
  const task = await createTourWithOutfits(base)
  const person = (bytes: Buffer) =>
    sendReferenceUpload(base, task.id, 'person', {
      expectedVersion: task.version,
      fileName: 'drawing.mp4',
      contentType: 'video/mp4',
      bytes,
    })
  const two = await person(encode(illustration([158, 482])))
  assertJmError(two.response, base.group, 422, 'JM_REFERENCE_INVALID')
  assert.match(two.response.text, /多张/)
  const bytes = encode(frame)
  const uploaded = await person(bytes)
  const body = referenceBodyOf(uploaded.response, 200)
  const processed = processedOf(body.reference as Record<string, unknown>)
  const crop = processed.crop as { x: number; y: number; width: number; height: number }
  assert.equal(processed.audio, false)
  assert.ok(crop.x < 100 && crop.x + crop.width < 450 && crop.y + crop.height < 330)
  assert.ok(Number(processed.width) * Number(processed.height) >= 409600)
}

async function uploadDelayedFrame(base: ReferenceBase, delayed: Buffer) {
  const other = await createTourWithOutfits(base)
  const bound = await uploadFirstSegmentBytes(base, other.id, {
    expectedVersion: other.version,
    fileName: 'first.mp4',
    bytes: delayed,
    probeWidth: 640,
    probeHeight: 960,
  })
  assert.equal(bound.status, 200)
  base.mediaSimulator.setFrameFixture(sourceVersionIdOf(base), {
    bytes: execFileSync(
      process.env.OPTISENSUS_RENDER_FFMPEG ?? 'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        'pipe:0',
        '-ss',
        '1.14',
        '-frames:v',
        '1',
        '-f',
        'image2pipe',
        '-c:v',
        'png',
        'pipe:1',
      ],
      { input: delayed, timeout: 15000 },
    ),
    width: 640,
    height: 960,
    contentType: 'image/png',
  })
  return other
}

test('JM-008 真实分类器识别偏左合成图形，多脸拒绝，按单脸位置选上衣，缓存命中不再抽帧', async (t) => {
  const env = await startApiHttpTestEnvironment({
    batch: 'jm',
    label: 'JM-008 合成取景',
    partSizeBytes: 65536,
    media: true,
    models: true,
  })
  t.after(() => env.stop())
  const base = await referenceBase(createTestFlowContext(env), env, 'face-cartoon')
  const frame = illustration([215])
  await checkPortrait(base, frame)
  const other = await uploadDelayedFrame(base, encode(frame, true))
  const extract = async (expectedVersion: number) =>
    extractionOf(await extractWardrobe(base, other.id, { expectedVersion }))
  const first = await extract(other.version + 1)
  assert.equal(first.cache_hit, false)
  assert.equal(first.extraction.quality.sample_ms, 1140)
  const request = base.mediaSimulator.executions.get(first.extraction.execution_id)?.request
  assert.ok(request?.operation === 'media.frame')
  assert.deepEqual(request.selection, {
    strategy: 'timestamp',
    point: { pts: 1140, timeBaseNumerator: 1, timeBaseDenominator: 1000 },
  })
  assert.ok(first.extraction.crop_region.y > 220 && first.extraction.crop_region.y < 320)
  assert.ok(first.extraction.height >= 320 && first.extraction.height < 500)
  const { grant } = referenceBodyOf(await wardrobeReadGrant(base, other.id))
  const result = await fetchGrant(grant as Parameters<typeof fetchGrant>[0])
  assert.equal(result.status, 200)
  const image = await loadImage(result.bytes)
  assert.equal(image.height, first.extraction.height)
  const pixel = createCanvas(1, 1).getContext('2d')
  pixel.drawImage(image, -Math.floor(image.width / 2), -Math.floor(image.height / 2))
  const [red, , blue] = pixel.getImageData(0, 0, 1, 1).data
  assert.ok(blue! > red! + 80, '取回应包含合成的蓝色上衣')
  const count = base.mediaSimulator.executions.size
  const cached = await extract(first.task_version)
  assert.equal(cached.cache_hit, true)
  assert.equal(cached.extraction.id, first.extraction.id)
  assert.equal(base.mediaSimulator.executions.size, count)
  const manual = extractionOf(
    await extractWardrobe(base, other.id, {
      expectedVersion: cached.task_version,
      crop: first.extraction.crop_region,
    }),
  )
  assert.equal(manual.cache_hit, false)
  assert.notEqual(manual.extraction.id, first.extraction.id)
  const hand = base.mediaSimulator.executions.get(manual.extraction.execution_id)?.request
  assert.ok(hand?.operation === 'media.frame')
  assert.deepEqual(hand.selection, { strategy: 'head' })
})
