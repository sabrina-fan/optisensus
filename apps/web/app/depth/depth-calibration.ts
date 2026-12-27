import type { PreviewSourceInfo } from '../../lib/preview-model.ts'
import type { ModelCapability } from '../../lib/model-settings-types.ts'

export type Point = [number, number]
export type Marks = { frame: number; near?: Point; far?: Point }
export type CalibrationClock = {
  width: number
  height: number
  frames: number
  duration: number
  sourceWidth: number
  sourceHeight: number
}

export function usableProfile(profile: ModelCapability) {
  const auth = profile.authorization
  return (
    profile.purpose === 'vision.depth' &&
    profile.provider === 'volcengine-mediakit' &&
    profile.available &&
    auth.authorized &&
    auth.state === 'active' &&
    (auth.expiresAt === null || Date.parse(auth.expiresAt) > Date.now())
  )
}

function validateGeometry(source: PreviewSourceInfo) {
  const { width, height } = source
  if (
    !source.endConfirmed ||
    source.firstPts !== 0 ||
    source.rotation !== 0 ||
    source.codedWidth !== width ||
    source.codedHeight !== height
  )
    throw Error('需起点为零、无旋转且原始尺寸一致的完整视频')
}

export function workClock(source: PreviewSourceInfo): CalibrationClock {
  const { width, height, timeBaseNumerator: num, timeBaseDenominator: den, durationPts } = source
  validateGeometry(source)
  if (
    ![num, den, durationPts, width, height, durationPts * num * 30].every(
      (n) => Number.isSafeInteger(n) && n > 0,
    )
  )
    throw Error('无法核实原片时间基')
  const duration = (durationPts * num) / den
  const frames = Math.ceil((durationPts * num * 30) / den)
  if (frames < 1 || frames > 5400) throw Error('原片需为 1 到 5400 帧')
  const edge = Math.max(width, height)
  const short = Math.min(width, height)
  if (short < 72 || edge > short * 2.5 || width * height > 4096 * 2304)
    throw Error('原片短边至少 72 像素，长宽比不超过 2.5，像素总数不超过 4096 × 2304')
  const scale = Math.min(1, 1440 / edge)
  const even = (size: number) => 2 * Math.floor((size * scale) / 2)
  return {
    width: even(width),
    height: even(height),
    frames,
    duration,
    sourceWidth: width,
    sourceHeight: height,
  }
}

// 仅供已校验的原件。与 FFmpeg -noautorotate 一致，工作坐标采用编码方向。
export function pictureClock(source: PreviewSourceInfo) {
  const { codedWidth, codedHeight, rotation, width, height } = source
  const swapped = rotation === 90 || rotation === 270
  if (
    ![0, 90, 180, 270].includes(rotation) ||
    width !== (swapped ? codedHeight : codedWidth) ||
    height !== (swapped ? codedWidth : codedHeight)
  )
    throw Error('无法核实原片显示方向')
  const clock = workClock({ ...source, width: codedWidth, height: codedHeight, firstPts: 0, rotation: 0 })
  return { ...clock, rotation, displayWidth: width, displayHeight: height }
}

export function calibrationOf(marks: Marks[], cuts: number[], frameCount = 5400) {
  const calibration = marks.toSorted((a, b) => a.frame - b.frame)
  if (
    frameCount < 1 ||
    frameCount > 5400 ||
    calibration.length < (frameCount === 1 ? 1 : 2) ||
    calibration.some((m) => m.frame < 0 || m.frame >= frameCount) ||
    calibration.some((m, i) => i > 0 && m.frame === calibration[i - 1]?.frame) ||
    calibration.some((m) => !m.near || !m.far || String(m.near) === String(m.far))
  )
    return null
  return { calibration, ...(cuts.length ? { cuts: cuts.toSorted((a, b) => a - b) } : {}) }
}
