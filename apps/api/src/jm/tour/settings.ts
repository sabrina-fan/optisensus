import { JmError } from '../errors.ts'
import { THEMES } from './catalog-areas.ts'
import { DEFAULTS, PRODUCTS as PRODUCT_ROWS, stylesFor } from './catalog-options.ts'
import type { TourProductChoice, TourSettings, TourThemeId } from './types.ts'

const ALLOWED_THEMES = new Set(Object.keys(THEMES))
const ALLOWED_ROUTES = new Set(['auto', 'theme'])
const ALLOWED_OUTFIT_POLICY = new Set(['base', 'occasional'])
const ALLOWED_CAMERAS = new Set(['selfie', 'follow'])
const ALLOWED_RHYTHM = new Set(['auto', 'long', 'short'])
const ALLOWED_PACING = new Set(['continuous', 'adaptive'])
const PET_WORDS = ['宠物', '猫', '狗', '牵引', '项圈']

function settingsError(message: string): never {
  throw new JmError('JM_TOUR_OPTIONS_INVALID', message)
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function chosen(record: Record<string, unknown>, key: keyof TourSettings): unknown {
  return Object.hasOwn(record, key) ? record[key] : DEFAULTS[key]
}

function enumValue(value: unknown, allowed: ReadonlySet<string>, key: string): string {
  if (typeof value !== 'string' || !allowed.has(value)) {
    settingsError(`场景带看选项无效：${key}`)
  }
  return value
}

function textValue(value: unknown): string {
  if (typeof value !== 'string' || Array.from(value).length > 1000) {
    settingsError('产品说明与拍摄要求各最多1000字')
  }
  return value
}

function shapeOf(record: Record<string, unknown>): TourSettings {
  const theme = enumValue(chosen(record, 'theme'), ALLOWED_THEMES, 'theme') as TourThemeId
  const styles = new Set(stylesFor(theme).map((style) => style.id))
  const style = enumValue(chosen(record, 'style'), styles, 'style')
  const route = enumValue(chosen(record, 'route'), ALLOWED_ROUTES, 'route')
  const outfitPolicy = enumValue(chosen(record, 'outfit_policy'), ALLOWED_OUTFIT_POLICY, 'outfit_policy')
  const products = new Set(['auto', ...Object.keys(PRODUCT_ROWS)])
  const product = enumValue(chosen(record, 'product'), products, 'product')
  const camera = enumValue(chosen(record, 'camera'), ALLOWED_CAMERAS, 'camera')
  const rhythm = enumValue(chosen(record, 'rhythm'), ALLOWED_RHYTHM, 'rhythm')
  const pacingRaw = chosen(record, 'shot_pacing')
  if (typeof pacingRaw !== 'string' || !ALLOWED_PACING.has(pacingRaw)) settingsError('镜头密度无效')
  const pacing = pacingRaw
  const productDetails = textValue(chosen(record, 'product_details'))
  const notes = textValue(chosen(record, 'notes'))
  const extras = chosen(record, 'extras')
  if (typeof extras !== 'boolean') settingsError('背景人物设置无效')
  return {
    theme,
    style,
    route: route as TourSettings['route'],
    outfit_policy: outfitPolicy as TourSettings['outfit_policy'],
    product,
    product_details: productDetails,
    camera: camera as TourSettings['camera'],
    rhythm: rhythm as TourSettings['rhythm'],
    shot_pacing: pacing as TourSettings['shot_pacing'],
    extras,
    notes,
  }
}

export function normalizeTourSettings(raw: unknown): TourSettings {
  if (raw === undefined) return { ...DEFAULTS }
  if (!isPlainRecord(raw)) settingsError('场景带看设置无效')
  return shapeOf(raw)
}

export function mergeTourSettings(current: TourSettings, patch: unknown): TourSettings {
  if (patch === undefined) return normalizeTourSettings(current)
  if (!isPlainRecord(patch)) settingsError('场景带看设置无效')
  return normalizeTourSettings({ ...current, ...patch })
}

function autoProduct(text: string): string {
  const found = Object.entries(PRODUCT_ROWS)
    .filter(([key]) => key !== 'general')
    .filter(([, data]) => data.keywords.some((word) => text.includes(word)))
    .map(([key]) => key)
  return found.length === 1 ? found[0]! : 'general'
}

export function productOf(settings: TourSettings, script: string): TourProductChoice {
  const text = `${script} ${settings.product_details}`
  const key = settings.product === 'auto' ? autoProduct(text) : settings.product
  const product = PRODUCT_ROWS[key] ?? PRODUCT_ROWS.general!
  let title = product.title
  let process = product.process
  if (key === 'general' && !PET_WORDS.some((word) => text.includes(word))) {
    title = settings.product_details.trim() || '文案所述产品'
    process = '仅展示文案或产品参考素材中明确存在的成品、检查和包装；未提供制造资料时不臆造具体工序'
  }
  return { id: key, title, process, details: settings.product_details }
}
