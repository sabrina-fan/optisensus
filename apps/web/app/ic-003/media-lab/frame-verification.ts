import { seekVideoTo } from './browser-media.ts'
import { decodeFrameMarker, FRAME_MARKER_LAYOUT } from './frame-marker.ts'
import { trimFrameRange, type FrameRange } from './timing.ts'
import type { TrimRange } from './audio-trim-runtime.ts'

export type FrameVerification = {
  frameRange: FrameRange
  expected: number[]
  observed: number[]
}

function waitFramePaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve())
  })
}

async function decodeVideoFrame(
  video: HTMLVideoElement,
  context: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  frame: number,
  fps: number,
): Promise<number> {
  await seekVideoTo(video, (frame + 0.5) / fps)
  await waitFramePaint()
  context.drawImage(video, 0, 0, canvas.width, canvas.height)
  const image = context.getImageData(0, 0, canvas.width, canvas.height)
  const decoded = decodeFrameMarker(canvas.width, canvas.height, image.data)
  if (!decoded.ok) throw new Error(`第 ${frame} 帧标记无法解码：${decoded.reason}`)
  return decoded.frameIndex
}

export async function verifyRenderedFrames(
  video: HTMLVideoElement,
  range: TrimRange,
  duration: number,
  fps = 30,
): Promise<FrameVerification> {
  const frameRange = trimFrameRange(range.start, range.end, fps, duration > 0 ? duration : undefined)
  const expected = Array.from({ length: frameRange.frameCount }, (_, index) => frameRange.firstFrame + index)
  const unsupported = expected.find((frame) => frame < 0 || frame > 63)
  if (unsupported !== undefined) {
    throw new Error(`帧标记仅支持 0–63 帧，区间为 ${frameRange.firstFrame}–${frameRange.lastFrame}`)
  }
  const canvas = document.createElement('canvas')
  canvas.width = FRAME_MARKER_LAYOUT.width
  canvas.height = FRAME_MARKER_LAYOUT.height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('无法创建帧核对画布')
  const observed: number[] = []
  for (const frame of expected) {
    observed.push(await decodeVideoFrame(video, context, canvas, frame, fps))
  }
  const mismatch = expected.findIndex((frame, index) => observed[index] !== frame)
  if (mismatch >= 0) {
    throw new Error(
      `第 ${expected[mismatch]} 帧期望标记 ${expected[mismatch]}，实际解码 ${observed[mismatch]}`,
    )
  }
  return { frameRange, expected, observed }
}
