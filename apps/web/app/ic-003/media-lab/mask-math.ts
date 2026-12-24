export type CanvasRectLike = {
  left: number
  top: number
  width: number
  height: number
}

export function toNaturalPoint(
  rect: CanvasRectLike,
  canvasWidth: number,
  canvasHeight: number,
  clientX: number,
  clientY: number,
): { x: number; y: number } {
  const width = Math.max(1, rect.width)
  const height = Math.max(1, rect.height)
  return {
    x: ((clientX - rect.left) / width) * canvasWidth,
    y: ((clientY - rect.top) / height) * canvasHeight,
  }
}

export function maskPixelCount(data: ArrayLike<number>): number {
  let count = 0
  for (let index = 3; index < data.length; index += 4) {
    if ((data[index] ?? 0) > 0) count += 1
  }
  return count
}
