import {
  asRecord,
  isNonNegativeInt,
  isNum,
  isPositiveInt,
  isText,
  parseList,
  stringArray,
  type JsonRecord,
} from './narration-tour-parse-primitives.ts'
import {
  parseTourSettings,
  type TourPacingSummary,
  type TourHistorySnapshot,
  type TourRoutePlan,
  type TourSegmentSummary,
  type TourShot,
  type TourSnapshot,
} from './narration-tour-types.ts'

const SEGMENT_TEXT_KEYS = [
  'theme',
  'style',
  'area',
  'area_title',
  'movement',
  'end_area',
  'route',
  'cut_policy',
  'cut_reason',
  'shot_end_area',
  'camera',
  'outfit_mode',
  'outfit_custom',
  'ending_pose',
  'action',
  'sound',
  'prompt',
] as const

type SegmentTextKey = (typeof SEGMENT_TEXT_KEYS)[number]

function parseShot(value: unknown): TourShot | undefined {
  const record = asRecord(value)
  if (!record || !isNum(record.start) || !isNum(record.end)) return undefined
  if (!isText(record.kind, 64) || !isText(record.text, 20_000) || !isText(record.description, 20_000)) {
    return undefined
  }
  return {
    start: record.start,
    end: record.end,
    kind: record.kind,
    text: record.text,
    description: record.description,
  }
}

function parseShots(value: unknown): TourShot[] | undefined {
  return parseList(value, parseShot)
}

function parseOptionalRate(value: unknown): number | null | undefined {
  if (value === null) return null
  return isNum(value) ? value : undefined
}

function parseSegmentText(record: JsonRecord): Record<SegmentTextKey, string> | undefined {
  const values = {} as Record<SegmentTextKey, string>
  for (const key of SEGMENT_TEXT_KEYS) {
    const raw = record[key]
    const max = key === 'prompt' ? 200_000 : 20_000
    if (!isText(raw, max)) return undefined
    values[key] = raw
  }
  return values
}

function segmentNumbers(record: JsonRecord) {
  const { index, position, text, duration, status, frozen, has_file } = record
  if (!isNonNegativeInt(index) || !isNonNegativeInt(position)) return undefined
  if (!isText(text, 200_000) || !isNum(duration)) return undefined
  if (typeof status !== 'string' || typeof frozen !== 'boolean' || typeof has_file !== 'boolean') {
    return undefined
  }
  return { index, position, text, duration, status, frozen, has_file }
}

function segmentNotes(record: JsonRecord): string | undefined {
  if (!Object.hasOwn(record, 'notes') || record.notes === undefined) return ''
  return isText(record.notes, 1000) ? record.notes : undefined
}

function parseSegmentSummary(value: unknown): TourSegmentSummary | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const routeAreas = stringArray(record.route_areas)
  const shots = parseShots(record.shots)
  const rate = parseOptionalRate(record.speech_rate)
  const values = parseSegmentText(record)
  const notes = segmentNotes(record)
  if (!routeAreas || shots === undefined || rate === undefined || !values || notes === undefined)
    return undefined
  const numbers = segmentNumbers(record)
  if (!numbers) return undefined
  return {
    ...numbers,
    speech_rate: rate,
    theme: values.theme,
    style: values.style,
    area: values.area,
    area_title: values.area_title,
    movement: values.movement,
    end_area: values.end_area,
    route: values.route,
    route_areas: routeAreas,
    cut_policy: values.cut_policy,
    cut_reason: values.cut_reason,
    shot_end_area: values.shot_end_area,
    camera: values.camera,
    outfit_mode: values.outfit_mode,
    outfit_custom: values.outfit_custom,
    notes,
    ending_pose: values.ending_pose,
    action: values.action,
    sound: values.sound,
    shots,
    prompt: values.prompt,
  }
}

export function parseSegments(value: unknown): TourSegmentSummary[] | undefined {
  return parseList(value, parseSegmentSummary)
}

export function parsePacing(value: unknown): TourPacingSummary | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  if (
    !isNum(record.duration) ||
    !isNum(record.target) ||
    !isNum(record.planned) ||
    !isNonNegativeInt(record.generation_segments) ||
    !isText(record.note, 1000) ||
    !isText(record.warning, 1000)
  ) {
    return undefined
  }
  return {
    duration: record.duration,
    target: record.target,
    planned: record.planned,
    generation_segments: record.generation_segments,
    note: record.note,
    warning: record.warning,
  }
}

function parseRoutePlan(value: unknown): TourRoutePlan | undefined {
  const record = asRecord(value)
  if (!record) return undefined
  const stops = stringArray(record.stops)
  if (
    stops === undefined ||
    !isNonNegativeInt(record.segment_count) ||
    !isNum(record.total_duration) ||
    !isText(record.style_title, 500) ||
    !isText(record.product_title, 500) ||
    !isText(record.route_text, 200_000)
  ) {
    return undefined
  }
  return {
    segment_count: record.segment_count,
    total_duration: record.total_duration,
    style_title: record.style_title,
    product_title: record.product_title,
    stops,
    route_text: record.route_text,
  }
}

function snapshotHead(record: JsonRecord) {
  const { kind, format_version, task_id, task_version, route_version } = record
  const { source, style, theme, digest } = record
  if (kind !== 'tour_route' || !isNum(format_version)) return undefined
  if (!isText(task_id, 128) || !isNonNegativeInt(task_version) || !isPositiveInt(route_version)) {
    return undefined
  }
  if (!isText(source, 64) || !isText(style, 64) || !isText(theme, 64) || !isText(digest, 64)) {
    return undefined
  }
  return { format_version, task_id, task_version, route_version, source, style, theme, digest }
}

export function parseSnapshot(value: unknown): TourSnapshot | null | undefined {
  if (value === null) return null
  const record = asRecord(value)
  if (!record) return undefined
  const head = snapshotHead(record)
  if (!head) return undefined
  const settings = parseTourSettings(record.settings)
  const pacing = parsePacing(record.pacing)
  const segments = parseSegments(record.segments)
  const routePlan = parseRoutePlan(record.route_plan)
  if (!settings || !pacing || !segments || !routePlan) return undefined
  return {
    kind: 'tour_route',
    ...head,
    settings,
    pacing,
    segments,
    route_plan: routePlan,
  }
}

export function parseHistorySnapshot(
  value: unknown,
  expectedDigest?: string,
): TourHistorySnapshot | null | undefined {
  const row = asRecord(value)
  if (row?.kind !== 'tour_route_summary') return parseSnapshot(value)
  const plan = parseRoutePlan(row.route_plan)
  if (!plan || typeof row.digest !== 'string' || !/^[0-9a-f]{64}$/u.test(row.digest)) return undefined
  if (expectedDigest !== undefined && expectedDigest !== row.digest) return undefined
  return { kind: 'tour_route_summary', digest: row.digest, route_plan: plan }
}
