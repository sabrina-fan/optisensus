import { depthFail } from './depth/errors.ts'

export type Calibration = {
  calibration: { frame: number; near: number[]; far: number[] }[]
  cuts?: number[]
}

function invalid(): never {
  return depthFail('INVALID_DEPTH_REQUEST', '请按工作帧提供已知远近点对和有序切点', 400)
}

function point(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((n) => Number.isSafeInteger(n) && n >= 0 && n < 2560)
  )
}

function ordered(frames: unknown[], minimum: number): frames is number[] {
  return frames.every((n, i) => {
    const previous = frames[i - 1]
    return (
      typeof n === 'number' &&
      Number.isSafeInteger(n) &&
      n >= minimum &&
      n < 5400 &&
      (i === 0 || (typeof previous === 'number' && n > previous))
    )
  })
}

function hasPoints(item: object): item is { near: number[]; far: number[] } {
  return 'near' in item && point(item.near) && 'far' in item && point(item.far)
}

function calibrationPair(item: unknown) {
  if (
    !item ||
    typeof item !== 'object' ||
    Object.keys(item).length !== 3 ||
    !('frame' in item) ||
    typeof item.frame !== 'number'
  )
    invalid()
  if (!hasPoints(item) || String(item.near) === String(item.far)) invalid()
  return { frame: item.frame, near: item.near, far: item.far }
}

function calibrationPoints(value: object, frameCount: number) {
  if (
    Object.keys(value).some((key) => key !== 'calibration' && key !== 'cuts') ||
    !('calibration' in value) ||
    !Array.isArray(value.calibration) ||
    value.calibration.length < (frameCount === 1 ? 1 : 2) ||
    value.calibration.length > 5400
  )
    invalid()
  const calibration = value.calibration.map(calibrationPair)
  if (
    calibration.some((item) => item.frame < 0 || item.frame >= frameCount) ||
    !ordered(
      calibration.map((item) => item.frame),
      0,
    )
  )
    invalid()
  return calibration
}

export function videoCalibration(
  parameters: Record<string, unknown>,
  frameCount = 5400,
): Calibration | undefined {
  if (!Object.hasOwn(parameters, 'videoDepth')) return undefined
  const value = parameters.videoDepth
  if (Object.keys(parameters).length !== 1 || !value || typeof value !== 'object') invalid()
  const calibration = calibrationPoints(value, frameCount)
  if (!('cuts' in value)) return { calibration }
  const cuts: unknown = value.cuts
  if (!Array.isArray(cuts) || !ordered(cuts, 1)) invalid()
  return { calibration, cuts }
}
