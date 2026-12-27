import type { DepthTrajectory, DepthTrajectoryKey } from '../depth/types.ts'
import { digestOf } from '../popost/canonical.ts'
import { RemakePlanError } from './errors.ts'
import type {
  RemakeDirection,
  RemakeKeyframe,
  RemakeReviewStatus,
  RemakeShot,
  RemakeShotPatch,
  RemakeTransitionKind,
} from './types.ts'

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function round5(value: number): number {
  return Number(value.toFixed(5))
}

export function shotDigestOf(shot: RemakeShot): string {
  return digestOf({
    index: shot.index,
    startFrame: shot.startFrame,
    endFrame: shot.endFrame,
    frames: shot.frames,
    source: shot.source,
    replacement: shot.replacement,
    camera: shot.camera,
    amount: shot.amount,
    transition: shot.transition,
    transitionFrames: shot.transitionFrames,
    direction: shot.direction,
    heading: shot.heading,
    body: shot.body,
    hideText: shot.hideText,
  })
}

function clearShotReview(shot: RemakeShot): RemakeShot {
  return {
    ...shot,
    review: {
      status: 'pending',
      note: null,
      confirmedVersion: null,
      confirmedShotDigest: null,
      reviewedByUserId: null,
      reviewedAt: null,
    },
  }
}

export function applyShotReview(
  shot: RemakeShot,
  input: { readonly status: RemakeReviewStatus; readonly note?: string | null },
  version: number,
  userId: string,
  nowIso: string,
): RemakeShot {
  const confirmed = input.status === 'approved'
  return {
    ...shot,
    review: {
      status: input.status,
      note: input.note ?? null,
      confirmedVersion: confirmed ? version : null,
      confirmedShotDigest: confirmed ? shotDigestOf(shot) : null,
      reviewedByUserId: userId,
      reviewedAt: nowIso,
    },
  }
}

const PATCHABLE_SHOT_KEYS = [
  'replacement',
  'camera',
  'amount',
  'transition',
  'transitionFrames',
  'direction',
  'heading',
  'body',
  'hideText',
] as const

function patchShot(shot: RemakeShot, patch: RemakeShotPatch): RemakeShot {
  const before = shotDigestOf(shot)
  const updates: Partial<RemakeShot> = {}
  for (const key of PATCHABLE_SHOT_KEYS) {
    if (patch[key] !== undefined) {
      Object.assign(updates, { [key]: patch[key] })
    }
  }
  const next: RemakeShot = { ...shot, ...updates }
  return shotDigestOf(next) === before ? next : clearShotReview(next)
}

export function updatePlanShots(
  shots: readonly RemakeShot[],
  patches: readonly RemakeShotPatch[],
): RemakeShot[] {
  const byIndex = new Map<number, RemakeShotPatch>()
  for (const patch of patches) {
    if (!Number.isSafeInteger(patch.index) || patch.index < 0 || patch.index >= shots.length) {
      throw new RemakePlanError('REMAKE_SHOT_NOT_FOUND', `镜头 ${patch.index + 1} 不存在`)
    }
    if (byIndex.has(patch.index)) {
      throw new RemakePlanError('REMAKE_PLAN_INVALID_INPUT', '同一次更新不能重复修改同一镜头')
    }
    byIndex.set(patch.index, patch)
  }
  return shots.map((shot) => {
    const patch = byIndex.get(shot.index)
    return patch === undefined ? shot : patchShot(shot, patch)
  })
}

export type ShotChangeover = {
  readonly transition: Exclude<RemakeTransitionKind, 'cut'>
  readonly frames: number
  readonly direction?: RemakeDirection
  readonly mode?: 'push'
}

export function changeoverForShot(shots: readonly RemakeShot[], index: number): ShotChangeover | undefined {
  if (index <= 0 || index >= shots.length) return undefined
  const current = shots[index]!
  const previous = shots[index - 1]!
  const maxFrames = Math.min(current.frames, previous.frames) - 1
  const frames = Math.min(current.transitionFrames, maxFrames)
  if (current.transition === 'cut' || frames < 2) return undefined
  const directional = current.transition === 'slide' || current.transition === 'wipe'
  return {
    transition: current.transition,
    frames,
    ...(directional ? { direction: current.direction } : {}),
    ...(current.transition === 'slide' ? { mode: 'push' as const } : {}),
  }
}

export function cameraPathForShot(shot: RemakeShot, media = false): RemakeKeyframe[] {
  const end = Math.max(0, shot.frames - 1)
  const k = shot.amount / 100
  const fixed: RemakeKeyframe[] = [
    [0, 0, 0, 1, 0],
    [end, 0, 0, 1, 0],
  ]
  if (shot.camera === 'fixed' || k <= 0) return fixed
  if (shot.camera === 'follow') {
    const source = media && shot.mediaKeys !== null ? shot.mediaKeys : shot.cameraKeys
    if (source.length === 0) return fixed
    return source.map(([f, x, y, z, a]) => [
      clamp(Math.round(f), 0, end),
      round5(clamp(x * k, -0.8, 0.8)),
      round5(clamp(y * k, -0.8, 0.8)),
      round5(clamp(1 + (z - 1) * k, 0.5, 3)),
      round5(clamp(a * k, -45, 45)),
    ])
  }
  const shift = round5(0.12 * k)
  if (shot.camera === 'pull') return [[0, 0, 0, round5(1 + shift), 0], fixed[1]!]
  if (shot.camera === 'push') return [fixed[0]!, [end, 0, 0, round5(1 + shift), 0]]
  const offsets: Record<'left' | 'right' | 'up' | 'down', [number, number]> = {
    left: [-shift, 0],
    right: [shift, 0],
    up: [0, -shift],
    down: [0, shift],
  }
  const [dx, dy] = offsets[shot.camera]
  return [fixed[0]!, [end, dx, dy, 1, 0]]
}

function interpolateCamera(keys: readonly RemakeKeyframe[], localFrame: number): RemakeKeyframe {
  if (keys.length === 0) return [localFrame, 0, 0, 1, 0]
  let left = keys[0]!
  let right = keys[keys.length - 1]!
  for (let index = 0; index < keys.length; index += 1) {
    const candidate = keys[index]!
    if (candidate[0] <= localFrame) left = candidate
    if (candidate[0] >= localFrame) {
      right = candidate
      break
    }
  }
  const span = Math.max(1, right[0] - left[0])
  const t = clamp((localFrame - left[0]) / span, 0, 1)
  return [
    localFrame,
    left[1] + (right[1] - left[1]) * t,
    left[2] + (right[2] - left[2]) * t,
    left[3] + (right[3] - left[3]) * t,
    left[4] + (right[4] - left[4]) * t,
  ]
}

function depthShotKeys(keys: readonly DepthTrajectoryKey[], shot: RemakeShot): RemakeKeyframe[] {
  const inside = keys.filter((key) => key.frameIndex >= shot.startFrame && key.frameIndex < shot.endFrame)
  return inside.map((key) => {
    const local = key.frameIndex - shot.startFrame
    const base = interpolateCamera(shot.cameraKeys, local)
    return [
      local,
      round5(base[1] + clamp(key.dx * 0.5, -0.12, 0.12)),
      round5(base[2] + clamp(key.dy * 0.5, -0.12, 0.12)),
      base[3],
      base[4],
    ]
  })
}

function minimumTracked(shot: RemakeShot): number {
  return Math.max(2, Math.floor((shot.frames - 1) * 0.2))
}

function validKey(key: unknown): key is RemakeKeyframe {
  return Array.isArray(key) && key.length === 5 && key.every(Number.isFinite)
}

function usableTrack(shot: RemakeShot, keys: RemakeShot['mediaKeys']): boolean {
  if (!Array.isArray(keys) || keys.length < minimumTracked(shot)) return false
  let previous = -1
  for (const key of keys) {
    if (!validKey(key)) return false
    const frame = key[0]
    if (!Number.isInteger(frame) || frame <= previous || frame >= shot.frames) return false
    previous = frame
  }
  return true
}

export function canApplyDepth(shot: RemakeShot): boolean {
  return shot?.camera === 'follow' && shot.amount > 0 && Number.isInteger(shot.frames) && shot.frames > 0
}

export function hasUsableDepthTrack(shot: RemakeShot): boolean {
  return canApplyDepth(shot) && usableTrack(shot, shot.mediaKeys)
}

export function hasAppliedDepth(shots: readonly RemakeShot[]): boolean {
  return Array.isArray(shots) && shots.some(hasUsableDepthTrack)
}

export function requireAppliedDepth(applied: boolean): void {
  if (!applied) {
    throw new RemakePlanError('REMAKE_DEPTH_NO_TRACK', '没有可用于当前分镜的前景轨迹，无法执行深度复刻')
  }
}

export function applyDepthToShots(
  shots: readonly RemakeShot[],
  totalFrames: number,
  trajectory: DepthTrajectory,
  requireDepth = false,
): RemakeShot[] {
  if (trajectory.sourceFrameCount !== totalFrames) {
    throw new RemakePlanError('REMAKE_DEPTH_MISMATCH', '深度轨迹帧数与参考片不一致')
  }
  const updated = shots.map((shot) => {
    if (!canApplyDepth(shot)) return { ...shot, mediaKeys: null }
    const mediaKeys = depthShotKeys(trajectory.keys, shot)
    if (!usableTrack(shot, mediaKeys)) return { ...shot, mediaKeys: null }
    return { ...shot, mediaKeys }
  })
  if (requireDepth) requireAppliedDepth(hasAppliedDepth(updated))
  return updated
}
