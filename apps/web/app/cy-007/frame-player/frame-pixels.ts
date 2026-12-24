export const PIXEL_FRAME_LAYOUT = {
  width: 320,
  height: 180,
  cellCount: 8,
  versionBits: 3,
  frameBits: 5,
  cellStartX: 20,
  cellStepX: 35,
  cellY: 14,
  cellSize: 28,
  sampleOffsetX: 10,
  sampleOffsetY: 10,
  sampleSize: 8,
  darkThreshold: 90,
  brightThreshold: 165,
} as const

/**
 * Synthetic fixtures drive their visible version marker from a 3-bit version code
 * and a 5-bit frame index painted into the frame itself. The mapping below is
 * fixture metadata only; it is deliberately not derived from the version's edit
 * list or timestamp mapping, so decoding the pixels is an independent observation.
 */
export const PIXEL_VERSION_MARKERS: Readonly<Record<number, string>> = {
  1: 'CFR24-RAW',
  2: 'CFR24-SAMPLE',
  3: 'CFR24-FINAL',
  4: 'CFR24-OUT1',
  5: 'CFR24-DETAIL-LAST',
}

export type PixelDecodeFailureCode = 'size-too-small' | 'unsupported-size' | 'ambiguous' | 'invalid-version'

export type PixelDecodeResult =
  | {
      ok: true
      versionCode: number
      frameIndex: number
      versionMarker: string
      frameLabel: string
    }
  | {
      ok: false
      code: PixelDecodeFailureCode
      reason: string
      cellIndex?: number
    }

function cellLuma(width: number, data: ArrayLike<number>, cellIndex: number): number {
  const layout = PIXEL_FRAME_LAYOUT
  const x0 = layout.cellStartX + cellIndex * layout.cellStepX + layout.sampleOffsetX
  const y0 = layout.cellY + layout.sampleOffsetY
  let sum = 0
  let count = 0
  for (let y = y0; y < y0 + layout.sampleSize; y += 1) {
    for (let x = x0; x < x0 + layout.sampleSize; x += 1) {
      const index = (y * width + x) * 4
      const r = data[index] ?? 0
      const g = data[index + 1] ?? 0
      const b = data[index + 2] ?? 0
      sum += 0.2126 * r + 0.7152 * g + 0.0722 * b
      count += 1
    }
  }
  return sum / count
}

function validateDimensions(
  width: number,
  height: number,
  rgbaLength: number,
): Extract<PixelDecodeResult, { ok: false }> | null {
  const layout = PIXEL_FRAME_LAYOUT
  if (width < layout.width || height < layout.height) {
    return { ok: false, code: 'size-too-small', reason: '画面尺寸小于样片条码区域' }
  }
  if (width !== layout.width || height !== layout.height) {
    return { ok: false, code: 'unsupported-size', reason: '画面尺寸与合成样片不一致' }
  }
  if (rgbaLength < width * height * 4) {
    return { ok: false, code: 'size-too-small', reason: '像素数据不足' }
  }
  return null
}

interface CellBits {
  ok: true
  bits: number[]
}

function readCellBits(
  width: number,
  rgba: ArrayLike<number>,
): CellBits | Extract<PixelDecodeResult, { ok: false }> {
  const layout = PIXEL_FRAME_LAYOUT
  const bits: number[] = []
  for (let cell = 0; cell < layout.cellCount; cell += 1) {
    const luma = cellLuma(width, rgba, cell)
    if (luma <= layout.darkThreshold) {
      bits.push(0)
    } else if (luma >= layout.brightThreshold) {
      bits.push(1)
    } else {
      return {
        ok: false,
        code: 'ambiguous',
        reason: `第 ${cell + 1} 个画面标记色块灰度过界，无法确定版本或帧号`,
        cellIndex: cell,
      }
    }
  }
  return { ok: true, bits }
}

function bitsToNumber(bits: readonly number[], start: number, end: number): number {
  let value = 0
  for (let index = start; index < end; index += 1) {
    value = value * 2 + (bits[index] ?? 0)
  }
  return value
}

function decodeVersion(
  bits: readonly number[],
): { ok: true; versionCode: number; marker: string } | Extract<PixelDecodeResult, { ok: false }> {
  const versionCode = bitsToNumber(bits, 0, PIXEL_FRAME_LAYOUT.versionBits)
  const versionMarker = PIXEL_VERSION_MARKERS[versionCode]
  if (versionMarker === undefined) {
    return {
      ok: false,
      code: 'invalid-version',
      reason: `画面版本码 ${versionCode} 未在合成样片清单中登记`,
    }
  }
  return { ok: true, versionCode, marker: versionMarker }
}

export function decodeFramePixels(width: number, height: number, rgba: ArrayLike<number>): PixelDecodeResult {
  const invalid = validateDimensions(width, height, rgba.length)
  if (invalid) return invalid
  const cells = readCellBits(width, rgba)
  if (!cells.ok) return cells
  const version = decodeVersion(cells.bits)
  if (!version.ok) return version
  const frameIndex = bitsToNumber(cells.bits, PIXEL_FRAME_LAYOUT.versionBits, PIXEL_FRAME_LAYOUT.cellCount)
  return {
    ok: true,
    versionCode: version.versionCode,
    frameIndex,
    versionMarker: version.marker,
    frameLabel: String(frameIndex),
  }
}
