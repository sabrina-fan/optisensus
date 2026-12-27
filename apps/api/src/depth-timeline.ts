import { depthFail } from './depth/errors.ts'

export type VideoClock = {
  width: number
  height: number
  timeBase: string
  pts: number[]
  duration: number
}

function badTime(): never {
  return depthFail('DEPTH_FRAME_TIME_INVALID', '视频时长、时间基或逐帧 PTS 不符合要求')
}

function clock(source: VideoClock) {
  const { width, height, timeBase, duration, pts } = source
  if (
    ![width, height].every((n) => Number.isSafeInteger(n) && n >= 2 && n % 2 === 0) ||
    Math.max(width, height) > 2560 ||
    Math.min(width, height) > 1440
  ) {
    depthFail('DEPTH_FRAME_DIMENSIONS_INVALID', '工作视频尺寸无效或超过 2K')
  }
  const ratio = parseTimeBase(timeBase)
  const { num, den } = ratio
  if (
    !Number.isSafeInteger(duration) ||
    duration < 1 ||
    !Number.isSafeInteger(duration * num * 30) ||
    duration * num > 600 * den
  )
    badTime()
  validateTimestamps(pts, duration)
  return ratio
}

function validateTimestamps(pts: number[], duration: number) {
  if (
    pts.length < 1 ||
    pts.length > 72000 ||
    pts.some((v, i) => !Number.isSafeInteger(v) || (i > 0 && v <= pts[i - 1]!)) ||
    pts.at(-1)! - pts[0]! >= duration
  )
    badTime()
}

function parseTimeBase(timeBase: string) {
  const [num, den] = timeBase.split('/').map(Number)
  if (!num || !den || !Number.isSafeInteger(num) || !Number.isSafeInteger(den) || num < 1 || den < 1)
    badTime()
  return { num, den }
}

// fps=30:round=up changes picture on the first tick at or after its source PTS.
export function workTimeline(source: VideoClock) {
  const { num, den } = clock(source)
  const { pts, width, height } = source
  const frameCount = Math.ceil((source.duration * num * 30) / den)
  if (frameCount < 1) badTime()
  let index = 0
  const sourcePts = Array.from({ length: frameCount }, (_, tick) => {
    while (index + 1 < pts.length && (pts[index + 1]! - pts[0]!) * num * 30 <= tick * den) index++
    return pts[index]!
  })
  return {
    width,
    height,
    frameCount,
    durationMs: Math.round((frameCount * 1000) / 30),
    sourceTimeBase: source.timeBase,
    sourcePts,
    fpsNumerator: 30 as const,
    fpsDenominator: 1 as const,
  }
}

export type WorkTimeline = ReturnType<typeof workTimeline>

export function verifyTimeline(source: VideoClock, expected: WorkTimeline) {
  const { num, den } = clock(source)
  if (source.width !== expected.width || source.height !== expected.height)
    depthFail('DEPTH_FRAME_DIMENSIONS_INVALID', '工作片与深度片尺寸不同')
  if (source.pts.length !== expected.frameCount)
    depthFail('DEPTH_FRAMES_MISSING', '视频帧数与工作时间轴不一致')
  if (
    source.duration * num * 30 !== expected.frameCount * den ||
    source.pts.some((pts, i) => pts * num * 30 !== i * den)
  )
    badTime()
}

// IC-015/016 apply the original project limits before creating any platform order.
export function businessTimeline(source: VideoClock) {
  const { width, height, timeBase, duration } = source
  const [num, den] = timeBase.split('/').map(Number)
  if (!num || !den || duration * num * 100 > 18001 * den) badTime()
  const edge = Math.max(width, height)
  if (width * height > 4096 * 2304 || Math.min(width, height) < 72 || edge > 2.5 * Math.min(width, height))
    return depthFail('DEPTH_FRAME_DIMENSIONS_INVALID', '原片短边、像素总数或宽高比不符合深度要求')
  const scale = Math.min(1, 1440 / edge)
  const timeline = workTimeline({
    ...source,
    width: 2 * Math.floor((width * scale) / 2),
    height: 2 * Math.floor((height * scale) / 2),
  })
  if (timeline.frameCount > 5400) badTime()
  return timeline
}
