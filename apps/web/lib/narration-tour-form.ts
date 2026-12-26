import type {
  JmTourDetail,
  JmTourOperation,
  TourAreaOption,
  TourCatalog,
  TourSegmentSummary,
  TourSettings,
} from './narration-tour-types.ts'

export type TourPlanRow = {
  theme: string
  area: string
  notes: string
  camera: string
  outfit_mode: string
  outfit_custom: string
  movement: string
  end_area: string
  cut_policy: string
  cut_reason: string
  shot_end_area: string
  ending_pose: string
}

export type TourPlanField = keyof TourPlanRow

export type TourOption = { value: string; label: string }

export const TOUR_LOCKED_MESSAGE = '本轮已有生成或提交记录，请先在当前任务重新制作；原视频和记录会保留'
export const TOUR_NO_PENDING_MESSAGE = '没有未生成的片段；已付费片段请预览后再决定是否重新制作'

const CUT_POLICY_LABELS: Record<string, string> = {
  continuous: '连续拍摄',
  multi_area: '多区域硬切',
  long_action: '省略较长动作',
  reframe: '同段换区域两镜',
}

const MOVEMENT_LABELS: Record<string, string> = { stay: '留在本区域', walk: '步行到下一区域' }
const POSE_LABELS: Record<string, string> = { auto: '自动判断', standing: '站姿', seated: '坐姿' }
const CAMERA_LABELS: Record<string, string> = { follow: '跟随他拍', selfie: '手持自拍' }

export const CUT_POLICY_OPTIONS: TourOption[] = Object.entries(CUT_POLICY_LABELS).map(([value, label]) => ({
  value,
  label,
}))
export const MOVEMENT_OPTIONS: TourOption[] = Object.entries(MOVEMENT_LABELS).map(([value, label]) => ({
  value,
  label,
}))
export const POSE_OPTIONS: TourOption[] = Object.entries(POSE_LABELS).map(([value, label]) => ({
  value,
  label,
}))
export const CAMERA_OPTIONS: TourOption[] = Object.entries(CAMERA_LABELS).map(([value, label]) => ({
  value,
  label,
}))

export function tourThemeOptions(catalog: TourCatalog | null): TourOption[] {
  if (!catalog) return [{ value: 'factory', label: '产品工厂' }]
  return Object.entries(catalog.themes).map(([value, theme]) => ({ value, label: theme.title }))
}

export function tourStyleOptions(catalog: TourCatalog | null, theme: string): TourOption[] {
  const styles = catalog?.themes[theme]?.styles
  if (!styles || styles.length === 0) return [{ value: 'natural', label: '自然风格' }]
  return styles.map((style) => ({ value: style.id, label: style.title }))
}

export function tourProductOptions(catalog: TourCatalog | null): TourOption[] {
  if (!catalog) return [{ value: 'auto', label: '按文案判断' }]
  return Object.entries(catalog.products).map(([value, label]) => ({ value, label }))
}

export function tourThemeAreas(catalog: TourCatalog | null, theme: string): TourAreaOption[] {
  return catalog?.themes[theme]?.areas ?? []
}

export function tourAreaOptions(catalog: TourCatalog | null, theme: string): TourOption[] {
  return tourThemeAreas(catalog, theme).map((area) => ({ value: area.id, label: area.title }))
}

export function tourOutfitOptions(catalog: TourCatalog | null, theme: string, area: string): TourOption[] {
  const areaInfo = tourThemeAreas(catalog, theme).find((entry) => entry.id === area)
  const outfits = areaInfo?.outfits ?? ['base', 'custom']
  return outfits.map((id) => ({ value: id, label: catalog?.outfits[id] ?? id }))
}

export function tourEndAreaOptions(catalog: TourCatalog | null, theme: string, area: string): TourOption[] {
  const areas = tourThemeAreas(catalog, theme)
  const info = areas.find((entry) => entry.id === area)
  const destinations = info?.destinations ?? []
  const options = destinations
    .filter((id) => id !== area)
    .map((id) => ({
      value: id,
      label: areas.find((entry) => entry.id === id)?.title ?? id,
    }))
  return [{ value: '', label: '留在起点区域' }, ...options]
}

export function tourShotEndOptions(catalog: TourCatalog | null, theme: string, area: string): TourOption[] {
  const areas = tourThemeAreas(catalog, theme)
  const info = areas.find((entry) => entry.id === area)
  const destinations = info?.shot_destinations ?? []
  return [
    { value: '', label: '不设置第二镜区域' },
    ...destinations.map((id) => ({
      value: id,
      label: areas.find((entry) => entry.id === id)?.title ?? id,
    })),
  ]
}

export function ensureOption(options: readonly TourOption[], value: string): TourOption[] {
  if (value.length === 0 || options.some((option) => option.value === value)) return [...options]
  return [...options, { value, label: value }]
}

export function optionLabel(options: readonly TourOption[], value: string): string {
  return options.find((option) => option.value === value)?.label ?? value
}

function planRowOfSegment(segment: TourSegmentSummary): TourPlanRow {
  return {
    theme: segment.theme,
    area: segment.area,
    notes: segment.notes ?? '',
    camera: segment.camera,
    outfit_mode: segment.outfit_mode,
    outfit_custom: segment.outfit_custom,
    movement: segment.movement,
    end_area: segment.end_area,
    cut_policy: segment.cut_policy,
    cut_reason: segment.cut_reason,
    shot_end_area: segment.shot_end_area,
    ending_pose: segment.ending_pose,
  }
}

export function planRowsFromDetail(detail: JmTourDetail | null): TourPlanRow[] {
  if (!detail) return []
  if (detail.segments.length > 0) return detail.segments.map(planRowOfSegment)
  const snapshot = detail.snapshot?.segments ?? []
  return snapshot.map(planRowOfSegment)
}

export function planRowsForTheme(
  rows: readonly TourPlanRow[],
  theme: string,
  catalog: TourCatalog | null,
): TourPlanRow[] {
  const areas = tourThemeAreas(catalog, theme)
  const firstArea = areas[0]?.id ?? 'production'
  return rows.map((row) => ({
    ...row,
    theme,
    area: areas.some((entry) => entry.id === row.area) ? row.area : firstArea,
    movement: 'stay',
    end_area: '',
    shot_end_area: '',
    cut_policy: 'continuous',
    cut_reason: '',
    outfit_mode: 'base',
    outfit_custom: '',
  }))
}

export function setTourPlanField(
  rows: readonly TourPlanRow[],
  index: number,
  field: TourPlanField,
  value: string,
): TourPlanRow[] {
  return rows.map((row, position) => {
    if (position !== index) return row
    if (field === 'area') {
      return {
        ...row,
        area: value,
        movement: 'stay',
        end_area: '',
        shot_end_area: '',
        cut_policy: 'continuous',
        cut_reason: '',
        outfit_mode: 'base',
        outfit_custom: '',
      }
    }
    if (field === 'movement') {
      return { ...row, movement: value, end_area: value === 'stay' ? '' : row.end_area }
    }
    if (field === 'cut_policy') {
      return {
        ...row,
        cut_policy: value,
        cut_reason: value === 'continuous' ? '' : row.cut_reason,
        shot_end_area: value === 'reframe' ? row.shot_end_area : '',
      }
    }
    if (field === 'outfit_mode') {
      return { ...row, outfit_mode: value, outfit_custom: value === 'custom' ? row.outfit_custom : '' }
    }
    return { ...row, [field]: value }
  })
}

export function segmentNumbers(indices: readonly number[]): string {
  if (indices.length === 0) return '无'
  return indices.map((index) => `第 ${index + 1} 段`).join('、')
}

export function tourResultText(
  kind: string,
  updated: readonly number[],
  unchanged: readonly number[],
): string {
  const label = SOURCE_LABELS[kind] ?? kind
  return `${label}：更新 ${segmentNumbers(updated)}；保持原样 ${segmentNumbers(unchanged)}`
}

export function latestOperation(detail: JmTourDetail | null): JmTourOperation | null {
  return detail?.operations[0] ?? null
}

export const SOURCE_LABELS: Record<string, string> = {
  initial: '初始规划',
  update_task: '任务设置更新',
  save_plan: '保存带看路线',
  optimize_pending: '仅优化未生成片段',
  replan: '重新均衡分段',
  save_segments: '保存分段',
}

export const CUT_POLICY_LABEL_MAP = CUT_POLICY_LABELS
export const MOVEMENT_LABEL_MAP = MOVEMENT_LABELS

const TOUR_SETTINGS_ENUM_VALUES: Partial<Record<keyof TourSettings, readonly string[]>> = {
  route: ['auto', 'theme'],
  outfit_policy: ['base', 'occasional'],
  camera: ['selfie', 'follow'],
  rhythm: ['auto', 'long', 'short'],
  shot_pacing: ['adaptive', 'continuous'],
}

const TOUR_SETTINGS_TEXT_FIELDS: readonly TourSettingsKey[] = [
  'theme',
  'style',
  'product',
  'product_details',
  'notes',
]

type TourSettingsKey = keyof TourSettings

export function applyTourSettingsField(
  current: TourSettings,
  field: TourSettingsKey,
  value: string | boolean,
): TourSettings {
  if (field === 'extras') return { ...current, extras: value === true }
  const text = typeof value === 'string' ? value : ''
  const allowed = TOUR_SETTINGS_ENUM_VALUES[field]
  if (allowed) return allowed.includes(text) ? { ...current, [field]: text } : current
  if ((TOUR_SETTINGS_TEXT_FIELDS as readonly string[]).includes(field)) {
    return { ...current, [field]: text } as TourSettings
  }
  return { ...current, notes: text }
}
