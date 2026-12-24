import { hasAllowedKeys, hasExactKeys, isRecord, type ParseResult } from './validation.ts'

export type PanoramaView = { yaw: number; pitch: number; fov: number }

export type KeyValueStorage = {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export type PanoramaSourceRef = { key: string; digest?: string }

export type PanoramaViewExport = {
  app: typeof PANORAMA_VIEW_APP
  version: typeof PANORAMA_VIEW_VERSION
  sourceKey: string
  sourceDigest?: string
  view: PanoramaView
}

export type LoadStoredPanoramaView =
  | { status: 'default'; view: PanoramaView }
  | { status: 'stored'; view: PanoramaView }
  | { status: 'corrupt'; view: PanoramaView; reason: string }

export const PANORAMA_FOV_MIN = 25
export const PANORAMA_FOV_MAX = 110
const PITCH_MIN = -90
const PITCH_MAX = 90
const YAW_MIN = -180
const YAW_MAX = 180
export const PANORAMA_VIEW_APP = 'optisensus-panorama-view'
export const PANORAMA_VIEW_VERSION = 1
const STORAGE_PREFIX = 'optisensus:ic-004:panorama:'
const DIGEST_PATTERN = /^[0-9a-f]{64}$/

export function defaultPanoramaView(): PanoramaView {
  return { yaw: 0, pitch: 0, fov: 60 }
}

export function roundAngle(value: number): number {
  const rounded = Math.round(value * 10) / 10
  return Object.is(rounded, -0) ? 0 : rounded
}

export function normalizeYaw(value: number): number {
  const wrapped = ((((value + 180) % 360) + 360) % 360) - 180
  return roundAngle(wrapped === -180 ? 180 : wrapped)
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function finiteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
}

export function parsePanoramaView(value: unknown): ParseResult<PanoramaView> {
  if (!isRecord(value) || !hasExactKeys(value, ['yaw', 'pitch', 'fov'])) {
    return { ok: false, reason: '视角参数必须是包含 yaw、pitch、fov 的对象' }
  }
  if (!finiteInRange(value.yaw, YAW_MIN, YAW_MAX)) {
    return { ok: false, reason: 'yaw 必须在 -180～180 之间' }
  }
  if (!finiteInRange(value.pitch, PITCH_MIN, PITCH_MAX)) {
    return { ok: false, reason: 'pitch 必须在 -90～90 之间' }
  }
  if (!finiteInRange(value.fov, PANORAMA_FOV_MIN, PANORAMA_FOV_MAX)) {
    return { ok: false, reason: 'fov 必须在 25～110 之间' }
  }
  return { ok: true, value: { yaw: value.yaw, pitch: value.pitch, fov: value.fov } }
}

export function rotatePanoramaView(view: PanoramaView, yawDelta: number, pitchDelta: number): PanoramaView {
  return {
    yaw: normalizeYaw(view.yaw + yawDelta),
    pitch: roundAngle(clamp(view.pitch + pitchDelta, PITCH_MIN, PITCH_MAX)),
    fov: roundAngle(view.fov),
  }
}

export function dragPanoramaView(
  view: PanoramaView,
  deltaX: number,
  deltaY: number,
  viewport: { width: number; height: number },
): PanoramaView {
  if (viewport.width <= 0 || viewport.height <= 0) return view
  const aspect = viewport.width / viewport.height
  const tanHalf = Math.tan((view.fov * Math.PI) / 360)
  const horizontalFov = (2 * Math.atan(aspect * tanHalf) * 180) / Math.PI
  return rotatePanoramaView(
    view,
    (-deltaX * horizontalFov) / viewport.width,
    (deltaY * view.fov) / viewport.height,
  )
}

export function zoomPanoramaView(view: PanoramaView, fovDelta: number): PanoramaView {
  return {
    yaw: view.yaw,
    pitch: view.pitch,
    fov: roundAngle(clamp(view.fov + fovDelta, PANORAMA_FOV_MIN, PANORAMA_FOV_MAX)),
  }
}

export function panoramaStorageKey(sourceKey: string): string {
  return `${STORAGE_PREFIX}${sourceKey}`
}

export function saveStoredPanoramaView(
  storage: KeyValueStorage,
  sourceKey: string,
  viewInput: unknown,
): ParseResult<PanoramaView> {
  if (sourceKey.length === 0) return { ok: false, reason: '图源标识不能为空' }
  const parsed = parsePanoramaView(viewInput)
  if (!parsed.ok) return parsed
  const record = { version: PANORAMA_VIEW_VERSION, sourceKey, view: parsed.value }
  storage.setItem(panoramaStorageKey(sourceKey), JSON.stringify(record))
  return parsed
}

function parseStoredRecord(raw: string, sourceKey: string): ParseResult<PanoramaView> {
  let decoded: unknown
  try {
    decoded = JSON.parse(raw) as unknown
  } catch {
    return { ok: false, reason: '本地视角记录不是合法 JSON' }
  }
  if (!isRecord(decoded) || !hasExactKeys(decoded, ['version', 'sourceKey', 'view'])) {
    return { ok: false, reason: '本地视角记录结构无效' }
  }
  if (decoded.version !== PANORAMA_VIEW_VERSION) {
    return { ok: false, reason: '本地视角记录版本不支持' }
  }
  if (decoded.sourceKey !== sourceKey) {
    return { ok: false, reason: '本地视角记录图源不匹配' }
  }
  return parsePanoramaView(decoded.view)
}

export function loadStoredPanoramaView(storage: KeyValueStorage, sourceKey: string): LoadStoredPanoramaView {
  const raw = storage.getItem(panoramaStorageKey(sourceKey))
  if (raw === null) return { status: 'default', view: defaultPanoramaView() }
  const parsed = parseStoredRecord(raw, sourceKey)
  if (!parsed.ok) return { status: 'corrupt', view: defaultPanoramaView(), reason: parsed.reason }
  return { status: 'stored', view: parsed.value }
}

type ExportFields = { sourceKey: string; sourceDigest: string | undefined; view: unknown }

const EXPORT_REQUIRED = ['app', 'version', 'sourceKey', 'view'] as const
const EXPORT_OPTIONAL = ['sourceDigest'] as const

function isDigest(value: unknown): value is string {
  return typeof value === 'string' && DIGEST_PATTERN.test(value)
}

function buildExportValue(
  sourceKey: string,
  sourceDigest: string | undefined,
  view: PanoramaView,
): PanoramaViewExport {
  const base = {
    app: PANORAMA_VIEW_APP,
    version: PANORAMA_VIEW_VERSION,
    sourceKey,
    view,
  } as const
  return sourceDigest === undefined ? base : { ...base, sourceDigest }
}

export function exportPanoramaView(
  source: PanoramaSourceRef,
  viewInput: unknown,
): ParseResult<PanoramaViewExport> {
  if (source.key.length === 0) return { ok: false, reason: '图源标识不能为空' }
  const parsed = parsePanoramaView(viewInput)
  if (!parsed.ok) return parsed
  return { ok: true, value: buildExportValue(source.key, source.digest, parsed.value) }
}

export function serializePanoramaView(source: PanoramaSourceRef, viewInput: unknown): ParseResult<string> {
  const exported = exportPanoramaView(source, viewInput)
  if (!exported.ok) return exported
  return { ok: true, value: JSON.stringify(exported.value) }
}

function decodeRawExport(raw: unknown): ParseResult<unknown> {
  if (typeof raw !== 'string') return { ok: true, value: raw }
  try {
    return { ok: true, value: JSON.parse(raw) as unknown }
  } catch {
    return { ok: false, reason: '导出的视角参数不是合法 JSON' }
  }
}

function readExportFields(record: Record<string, unknown>): ParseResult<ExportFields> {
  if (record.app !== PANORAMA_VIEW_APP) {
    return { ok: false, reason: '导出的视角参数应用标识不匹配' }
  }
  if (record.version !== PANORAMA_VIEW_VERSION) {
    return { ok: false, reason: '导出的视角参数版本不支持' }
  }
  const sourceKey = record.sourceKey
  if (typeof sourceKey !== 'string' || sourceKey.length === 0) {
    return { ok: false, reason: '导出的视角参数缺少图源标识' }
  }
  const sourceDigest = record.sourceDigest
  if (sourceDigest !== undefined && !isDigest(sourceDigest)) {
    return { ok: false, reason: '导出的视角参数图源摘要无效' }
  }
  return { ok: true, value: { sourceKey, sourceDigest, view: record.view } }
}

export function parsePanoramaExport(raw: unknown): ParseResult<PanoramaViewExport> {
  const decoded = decodeRawExport(raw)
  if (!decoded.ok) return decoded
  if (!isRecord(decoded.value) || !hasAllowedKeys(decoded.value, EXPORT_REQUIRED, EXPORT_OPTIONAL)) {
    return { ok: false, reason: '导出的视角参数结构无效' }
  }
  const fields = readExportFields(decoded.value)
  if (!fields.ok) return fields
  const view = parsePanoramaView(fields.value.view)
  if (!view.ok) return view
  return {
    ok: true,
    value: buildExportValue(fields.value.sourceKey, fields.value.sourceDigest, view.value),
  }
}

export function importPanoramaView(
  storage: KeyValueStorage,
  source: PanoramaSourceRef,
  raw: unknown,
): ParseResult<PanoramaView> {
  if (source.key.length === 0) return { ok: false, reason: '图源标识不能为空' }
  const parsed = parsePanoramaExport(raw)
  if (!parsed.ok) return parsed
  const payload = parsed.value
  if (payload.sourceKey !== source.key) {
    return { ok: false, reason: '视角参数的图源与当前图源不一致' }
  }
  if (
    payload.sourceDigest !== undefined &&
    source.digest !== undefined &&
    payload.sourceDigest !== source.digest
  ) {
    return { ok: false, reason: '视角参数的图源摘要与当前图源不一致' }
  }
  return saveStoredPanoramaView(storage, source.key, payload.view)
}
