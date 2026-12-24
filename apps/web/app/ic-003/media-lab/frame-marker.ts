export const FRAME_MARKER_LAYOUT = {
  width: 320,
  height: 180,
  cellCount: 8,
  markerBits: [1, 0] as const,
  bitCount: 6,
  cellStartX: 24,
  cellStepX: 32,
  cellY: 24,
  cellSize: 20,
  brightThreshold: 128,
} as const

export type FrameMarkerResult = { ok: true; frameIndex: number } | { ok: false; reason: string }

function cellBit(width: number, rgba: ArrayLike<number>, cell: number): number {
  const layout = FRAME_MARKER_LAYOUT
  const x = layout.cellStartX + cell * layout.cellStepX + Math.floor(layout.cellSize / 2)
  const y = layout.cellY + Math.floor(layout.cellSize / 2)
  const offset = (y * width + x) * 4
  const luma = 0.299 * (rgba[offset] ?? 0) + 0.587 * (rgba[offset + 1] ?? 0) + 0.114 * (rgba[offset + 2] ?? 0)
  return luma >= layout.brightThreshold ? 1 : 0
}

export function decodeFrameMarker(width: number, height: number, rgba: ArrayLike<number>): FrameMarkerResult {
  const layout = FRAME_MARKER_LAYOUT
  if (width !== layout.width || height !== layout.height) {
    return { ok: false, reason: `画面尺寸 ${width}×${height} 与合成样片不一致` }
  }
  if (rgba.length < width * height * 4) {
    return { ok: false, reason: '像素数据不足' }
  }
  for (let index = 0; index < layout.markerBits.length; index += 1) {
    if (cellBit(width, rgba, index) !== layout.markerBits[index]) {
      return { ok: false, reason: '帧标记版本位不匹配' }
    }
  }
  let frameIndex = 0
  for (let index = 0; index < layout.bitCount; index += 1) {
    frameIndex = frameIndex * 2 + cellBit(width, rgba, layout.markerBits.length + index)
  }
  return { ok: true, frameIndex }
}
