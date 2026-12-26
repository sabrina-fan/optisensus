import { JmError } from '../errors.ts'
import type { JmJsonObject, JmSegment } from '../types.ts'
import { isJsonRecord, jsonObjectOf, numberOr, textOr, truthy } from './json.ts'
import type {
  TourCutPolicy,
  TourEndingPose,
  TourMovement,
  TourPlanData,
  TourShot,
  TourThemeId,
} from './types.ts'

export type WorkSegment = {
  raw: JmSegment
  position: number
  text: string
  duration: number
  tour: TourPlanData
  prompt: string
}

const CUT_POLICIES: readonly TourCutPolicy[] = ['continuous', 'multi_area', 'long_action', 'reframe']
const ENDING_POSES: readonly TourEndingPose[] = ['auto', 'standing', 'seated']
const MOVEMENTS: readonly TourMovement[] = ['stay', 'walk']

function cutPolicyOf(value: unknown): TourCutPolicy {
  return typeof value === 'string' && (CUT_POLICIES as readonly string[]).includes(value)
    ? (value as TourCutPolicy)
    : 'continuous'
}

function endingPoseOf(value: unknown): TourEndingPose {
  return typeof value === 'string' && (ENDING_POSES as readonly string[]).includes(value)
    ? (value as TourEndingPose)
    : 'auto'
}

function movementOf(value: unknown): TourMovement {
  return typeof value === 'string' && (MOVEMENTS as readonly string[]).includes(value)
    ? (value as TourMovement)
    : 'stay'
}

function cameraOf(value: unknown): 'selfie' | 'follow' {
  return value === 'selfie' ? 'selfie' : 'follow'
}

function shotsOf(value: unknown): TourShot[] {
  if (!Array.isArray(value)) return []
  const shots: TourShot[] = []
  for (const item of value) {
    if (!isJsonRecord(item)) continue
    shots.push({
      start: numberOr(item.start),
      end: numberOr(item.end),
      kind: 'presenter',
      text: textOr(item.text),
      description: textOr(item.description),
    })
  }
  return shots
}

export function readTourData(segment: JmSegment): TourPlanData | null {
  const raw = segment.tour
  if (!isJsonRecord(raw)) return null
  const theme = textOr(raw.theme, 'factory') as TourThemeId
  return {
    theme,
    ...(typeof raw.seed === 'number' ? { seed: raw.seed } : {}),
    ...(typeof raw.wardrobe === 'string' ? { wardrobe: raw.wardrobe } : {}),
    area: textOr(raw.area),
    title: textOr(raw.title),
    description: textOr(raw.description),
    camera: cameraOf(raw.camera),
    outfit_mode: textOr(raw.outfit_mode, 'base'),
    outfit_custom: textOr(raw.outfit_custom),
    notes: textOr(raw.notes),
    movement: movementOf(raw.movement),
    end_area: textOr(raw.end_area),
    cut_policy: cutPolicyOf(raw.cut_policy),
    cut_reason: textOr(raw.cut_reason),
    shot_end_area: textOr(raw.shot_end_area),
    ending_pose: endingPoseOf(raw.ending_pose),
    action: textOr(raw.action),
    shots: shotsOf(raw.shots),
  }
}

function planToJson(plan: TourPlanData): JmJsonObject {
  return jsonObjectOf(plan)
}

export function segmentText(segment: JmSegment): string {
  return typeof segment.text === 'string' ? segment.text : ''
}

export function segmentDuration(segment: JmSegment): number {
  return typeof segment.duration === 'number' && Number.isFinite(segment.duration) ? segment.duration : 0
}

export function isFrozenSegment(segment: JmSegment): boolean {
  const status = segment.status
  if (status === 'submitted' || status === 'submitting' || status === 'uncertain') return true
  return (
    truthy(segment.file) || truthy(segment.cost) || truthy(segment.submitted_at) || truthy(segment.record_key)
  )
}

export function buildWork(segments: readonly JmSegment[]): WorkSegment[] {
  return segments.map((raw, position) => {
    const tour = readTourData(raw)
    if (!tour) {
      throw new JmError('JM_TOUR_PLAN_INVALID', '本段缺少场景分镜，请保存文案重新规划')
    }
    return {
      raw,
      position,
      text: segmentText(raw),
      duration: segmentDuration(raw),
      tour,
      prompt: textOr(raw.prompt),
    }
  })
}

export function segmentFromWork(item: WorkSegment): JmSegment {
  return {
    ...item.raw,
    tour: planToJson(item.tour),
    prompt: item.prompt,
  } as JmSegment
}

export function cloneTour(plan: TourPlanData): TourPlanData {
  return JSON.parse(JSON.stringify(plan)) as TourPlanData
}
