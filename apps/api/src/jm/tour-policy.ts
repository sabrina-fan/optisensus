import { checkAllowed, failure, recordOf, type JmParsed } from './values.ts'

const ROW_KEYS = [
  'theme',
  'area',
  'notes',
  'camera',
  'outfit_mode',
  'outfit_custom',
  'movement',
  'end_area',
  'cut_policy',
  'cut_reason',
  'shot_end_area',
  'ending_pose',
]

function validExpectedVersion(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isSafeInteger(raw) && raw >= 1
}

function validPlanRows(raw: unknown): JmParsed<unknown[]> {
  if (!Array.isArray(raw)) {
    return failure(false, 'JM_TOUR_PLAN_INVALID', '分镜数量与分段不一致')
  }
  for (const row of raw) {
    const record = recordOf(row)
    if (!record) return failure(false, 'JM_TOUR_PLAN_INVALID', '分镜设置无效')
    const shape = checkAllowed(record, ROW_KEYS)
    if (!shape.ok) {
      return shape.tampered ? failure(true) : failure(false, 'JM_TOUR_PLAN_INVALID', '分镜设置无效')
    }
  }
  return { ok: true, value: raw }
}

export type SaveTourInput = {
  expectedVersion: number
  hasSettings: boolean
  tourSettings: unknown
  hasPlan: boolean
  plan: unknown[] | null
}

export function parseSaveTourBody(body: unknown): JmParsed<SaveTourInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['expectedVersion', 'tour_settings', 'plan'])
  if (!shape.ok) return failure(shape.tampered)
  if (!validExpectedVersion(record.expectedVersion)) return failure()
  const hasSettings = Object.hasOwn(record, 'tour_settings')
  const hasPlan = Object.hasOwn(record, 'plan')
  let plan: unknown[] | null = null
  if (hasPlan) {
    const rows = validPlanRows(record.plan)
    if (!rows.ok) return rows
    plan = rows.value
  }
  return {
    ok: true,
    value: {
      expectedVersion: record.expectedVersion,
      hasSettings,
      tourSettings: record.tour_settings,
      hasPlan,
      plan,
    },
  }
}
