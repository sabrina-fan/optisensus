import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  PIXEL_FRAME_LAYOUT,
  PIXEL_VERSION_MARKERS,
  decodeFramePixels,
} from '../app/cy-007/frame-player/frame-pixels.ts'

function samplePixels(
  versionCode: number,
  frameIndex: number,
  cellLuma: (bit: number, index: number) => number = (bit) => (bit === 1 ? 250 : 5),
): Uint8ClampedArray {
  const { width, height, cellStartX, cellStepX, cellY, cellSize, versionBits, cellCount } = PIXEL_FRAME_LAYOUT
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4
      pixels[i] = 30
      pixels[i + 1] = 30
      pixels[i + 2] = 30
      pixels[i + 3] = 255
    }
  }
  const bits: number[] = []
  for (let b = versionBits - 1; b >= 0; b -= 1) bits.push((versionCode >> b) & 1)
  for (let b = 4; b >= 0; b -= 1) bits.push((frameIndex >> b) & 1)
  for (let i = 0; i < cellCount; i += 1) {
    const bit = bits[i] ?? 0
    const luma = cellLuma(bit, i)
    const x0 = cellStartX + i * cellStepX
    const y0 = cellY
    for (let y = y0; y < y0 + cellSize; y += 1) {
      for (let x = x0; x < x0 + cellSize; x += 1) {
        const offset = (y * width + x) * 4
        pixels[offset] = luma
        pixels[offset + 1] = luma
        pixels[offset + 2] = luma
        pixels[offset + 3] = 255
      }
    }
  }
  return pixels
}

test('帧像素条码独立解码出版本标记与帧号，不依赖版本映射或时间戳', () => {
  for (const [versionCode, marker] of [
    [1, 'CFR24-RAW'],
    [2, 'CFR24-SAMPLE'],
    [3, 'CFR24-FINAL'],
    [4, 'CFR24-OUT1'],
    [5, 'CFR24-DETAIL-LAST'],
  ] as const) {
    assert.equal(PIXEL_VERSION_MARKERS[versionCode], marker)
    for (const frameIndex of [0, 1, 13, 19, 23]) {
      const decoded = decodeFramePixels(
        PIXEL_FRAME_LAYOUT.width,
        PIXEL_FRAME_LAYOUT.height,
        samplePixels(versionCode, frameIndex),
      )
      assert.deepEqual(decoded, {
        ok: true,
        versionCode,
        frameIndex,
        versionMarker: marker,
        frameLabel: String(frameIndex),
      })
    }
  }
})

test('色块灰度不确定、版本码未登记或尺寸不符时拒绝解码，不做容错猜测', () => {
  const gray = decodeFramePixels(
    PIXEL_FRAME_LAYOUT.width,
    PIXEL_FRAME_LAYOUT.height,
    samplePixels(2, 0, (_bit, index) => (index === 3 ? 128 : 250)),
  )
  assert.equal(gray.ok, false)
  if (gray.ok) return
  assert.equal(gray.code, 'ambiguous')
  assert.equal(gray.cellIndex, 3)

  const invalidVersion = decodeFramePixels(
    PIXEL_FRAME_LAYOUT.width,
    PIXEL_FRAME_LAYOUT.height,
    samplePixels(0, 5),
  )
  assert.equal(invalidVersion.ok, false)
  if (!invalidVersion.ok) assert.equal(invalidVersion.code, 'invalid-version')

  const small = decodeFramePixels(160, 90, new Uint8ClampedArray(160 * 90 * 4))
  assert.equal(small.ok, false)
  if (!small.ok) assert.equal(small.code, 'size-too-small')

  const scaled = decodeFramePixels(640, 360, new Uint8ClampedArray(640 * 360 * 4))
  assert.equal(scaled.ok, false)
  if (!scaled.ok) assert.equal(scaled.code, 'unsupported-size')
})
