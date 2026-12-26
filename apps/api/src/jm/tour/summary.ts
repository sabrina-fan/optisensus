import { createHash } from 'node:crypto'
import type { JmSegment } from '../types.ts'
import { ambience, areaTitle, selectedStyle, soundSetting } from './catalog.ts'
import { numberOr, stableStringify, textOr, truthy } from './json.ts'
import { pacingSummary } from './pacing.ts'
import { routeAreasOf, routeText } from './routes.ts'
import { buildWork, isFrozenSegment, readTourData } from './segment-model.ts'
import { productOf } from './settings.ts'
import type {
  TourPlanData,
  TourRouteSnapshot,
  TourRouteSource,
  TourSegmentSummary,
  TourSettings,
} from './types.ts'

function emptyPlan(settings: TourSettings): TourPlanData {
  return {
    theme: settings.theme as TourPlanData['theme'],
    area: '',
    title: areaTitle(settings.theme, ''),
    description: '',
    camera: settings.camera,
    outfit_mode: 'base',
    outfit_custom: '',
    notes: '',
    movement: 'stay',
    end_area: '',
    cut_policy: 'continuous',
    cut_reason: '',
    shot_end_area: '',
    ending_pose: 'auto',
    action: '',
    shots: [],
  }
}

function summaryOf(segment: JmSegment, position: number, settings: TourSettings): TourSegmentSummary {
  const plan = readTourData(segment)
  const data = plan ?? emptyPlan(settings)
  return {
    index: numberOr(segment.index, position),
    position,
    text: textOr(segment.text),
    duration: numberOr(segment.duration),
    speech_rate: typeof segment.speech_rate === 'number' ? segment.speech_rate : null,
    status: textOr(segment.status, 'draft'),
    frozen: isFrozenSegment(segment),
    has_file: truthy(segment.file),
    theme: data.theme,
    style: settings.style,
    area: data.area,
    area_title: areaTitle(data.theme, data.area) || data.title,
    movement: data.movement,
    end_area: data.end_area,
    route: routeText({
      theme: data.theme,
      area: data.area,
      title: data.title,
      movement: data.movement,
      end_area: data.end_area,
    }),
    route_areas: plan ? routeAreasOf(data) : [data.area],
    cut_policy: data.cut_policy,
    cut_reason: data.cut_reason,
    shot_end_area: data.shot_end_area,
    camera: data.camera,
    outfit_mode: data.outfit_mode,
    outfit_custom: data.outfit_custom,
    notes: data.notes,
    ending_pose: data.ending_pose,
    action: data.action,
    sound: soundSetting(data.theme, data.area) || ambience(data.theme, data.area),
    shots: data.shots,
    prompt: textOr(segment.prompt),
  }
}

export function summarizeTourSegments(
  segments: readonly JmSegment[],
  settings: TourSettings,
): TourSegmentSummary[] {
  return segments.map((segment, position) => summaryOf(segment, position, settings))
}

export function snapshotDigest(snapshot: TourRouteSnapshot | Record<string, unknown>): string {
  const copy = { ...(snapshot as Record<string, unknown>) }
  delete copy.digest
  return createHash('sha256').update(stableStringify(copy)).digest('hex')
}

export function buildTourRouteSnapshot(input: {
  taskId: string
  taskVersion: number
  routeVersion: number
  source: TourRouteSource
  settings: TourSettings
  script: string
  segments: readonly JmSegment[]
}): TourRouteSnapshot {
  const work = buildWork(input.segments)
  const summaries = summarizeTourSegments(input.segments, input.settings)
  const stops: string[] = []
  for (const summary of summaries) {
    if (!stops.includes(summary.area_title)) stops.push(summary.area_title)
  }
  const style = selectedStyle(input.settings.theme, input.settings.style)
  const product = productOf(input.settings, input.script)
  const snapshot: TourRouteSnapshot = {
    kind: 'tour_route',
    format_version: 1,
    task_id: input.taskId,
    task_version: input.taskVersion,
    route_version: input.routeVersion,
    source: input.source,
    style: input.settings.style,
    theme: input.settings.theme,
    settings: { ...input.settings },
    pacing: pacingSummary(work, input.settings.shot_pacing === 'adaptive'),
    segments: summaries,
    route_plan: {
      segment_count: summaries.length,
      total_duration: summaries.reduce((sum, summary) => sum + summary.duration, 0),
      style_title: style.title,
      product_title: product.title,
      stops,
      route_text: summaries.map((summary) => summary.route).join('；'),
    },
    digest: '',
  }
  snapshot.digest = snapshotDigest(snapshot)
  return snapshot
}
