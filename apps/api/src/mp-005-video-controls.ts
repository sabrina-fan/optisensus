import { hasExactKeys, isRecord, MP005_PATTERNS, matchesPattern } from './mp-005-contract-base.ts'

export type DraftSource = { invocationId: string; platformVersionId: string }
export type DraftPromotion = DraftSource & { canPromote: boolean; expiresAt: string }
type ShotLimits = {
  maxCount: number
  minDurationSec: number
  maxDurationSec: number
  maxTotalDurationSec: number
  modes: string[]
}
type ElementLimits = {
  maxCount: number
  roles: string[]
  maxReferencesPerElement: number
  mediaKinds: string[]
  modes: string[]
}
export type VideoControls = {
  draftPromotion?: { resolutions: ['1080p'] }
  shots?: ShotLimits
  elements?: ElementLimits
}
export type Shot = { prompt: string; durationSec: number }
export type ElementRef = { assetId: string; versionId: string }
export type VideoElement = { name: string; role: string; description?: string; references: ElementRef[] }
export type VideoInput = { sourceDraft?: DraftSource; shots?: Shot[]; elements?: VideoElement[] }

function draftSource(value: Record<string, unknown>): DraftSource | undefined {
  const { invocationId, platformVersionId } = value
  if (
    !matchesPattern(invocationId, MP005_PATTERNS.profileKey) ||
    !matchesPattern(platformVersionId, MP005_PATTERNS.profileKey)
  )
    return
  return { invocationId, platformVersionId }
}
export function parsePromotion(value: unknown): DraftPromotion | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ['invocationId', 'platformVersionId', 'canPromote', 'expiresAt'])
  )
    return
  const source = draftSource(value)
  const { expiresAt, canPromote } = value
  if (!source || typeof canPromote !== 'boolean' || typeof expiresAt !== 'string') return
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/u.test(expiresAt) ||
    !Number.isFinite(Date.parse(expiresAt)) ||
    new Date(expiresAt).toISOString().slice(0, 10) !== expiresAt.slice(0, 10)
  )
    return
  return { ...source, expiresAt, canPromote }
}
const modes = ['text2video', 'image2video', 'frames2video', 'multimodal2video']
function unique(raw: unknown, allowed?: string[]) {
  return (
    Array.isArray(raw) &&
    raw.length > 0 &&
    new Set(raw).size === raw.length &&
    raw.every((x: unknown) => typeof x === 'string' && x.trim() && (!allowed || allowed.includes(x)))
  )
}
function positive(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0
}
function shotLimits(v: unknown): v is ShotLimits {
  return (
    isRecord(v) &&
    hasExactKeys(v, ['maxCount', 'minDurationSec', 'maxDurationSec', 'maxTotalDurationSec', 'modes']) &&
    positive(v.maxCount) &&
    positive(v.minDurationSec) &&
    positive(v.maxDurationSec) &&
    positive(v.maxTotalDurationSec) &&
    v.minDurationSec <= v.maxDurationSec &&
    unique(v.modes, modes)
  )
}
function elementLimits(v: unknown): v is ElementLimits {
  return (
    isRecord(v) &&
    hasExactKeys(v, ['maxCount', 'roles', 'maxReferencesPerElement', 'mediaKinds', 'modes']) &&
    positive(v.maxCount) &&
    positive(v.maxReferencesPerElement) &&
    unique(v.roles) &&
    unique(v.mediaKinds, ['image', 'video', 'audio']) &&
    unique(v.modes, modes)
  )
}
function draftLimits(v: unknown) {
  return isRecord(v) && hasExactKeys(v, ['resolutions']) && unique(v.resolutions, ['1080p'])
}
export function parseVideoControls(
  raw: unknown,
  kinds: readonly string[] | undefined,
): VideoControls | undefined {
  if (!kinds?.includes('video') || !isRecord(raw)) return
  const checks: Record<string, (v: unknown) => boolean> = {
    draftPromotion: draftLimits,
    shots: shotLimits,
    elements: elementLimits,
  }
  const keys = Object.keys(raw)
  if (keys.length && keys.every((k) => Object.hasOwn(checks, k) && checks[k]?.(raw[k])))
    return raw as VideoControls
  return undefined
}
function promotionOptions(body: Record<string, unknown>) {
  return (
    body.resolution === '1080p' &&
    (body.references === undefined || (Array.isArray(body.references) && !body.references.length)) &&
    body.aspectRatio === undefined &&
    isRecord(body.parameters) &&
    Object.keys(body.parameters).length === 0
  )
}
export function parseVideoInput(body: Record<string, unknown>): VideoInput | undefined {
  const fields = controlKeys.filter((k) => Object.hasOwn(body, k))
  if (!fields.length) return {}
  if (fields.length !== 1) return
  if (body.kind !== 'video' || !body.expectedModel || body.workflow !== undefined || (body.count ?? 1) !== 1)
    return
  if (fields[0] === 'elements') return parseElements(body.elements)
  if (fields[0] === 'shots') return parseShots(body.shots)
  return parseSource(body)
}
function parseSource(body: Record<string, unknown>) {
  const source = body.sourceDraft
  if (
    !promotionOptions(body) ||
    !isRecord(source) ||
    !hasExactKeys(source, ['invocationId', 'platformVersionId'])
  )
    return
  const parsed = draftSource(source)
  return parsed && { sourceDraft: parsed }
}

const GENERATION_REQUIRED = ['purpose', 'profileKey', 'idempotencyKey', 'parameters', 'kind'] as const
const GENERATION_ALLOWED = new Set([
  ...GENERATION_REQUIRED,
  'expectedModel',
  'references',
  'aspectRatio',
  'resolution',
  'count',
  'workflow',
  'sourceDraft',
  'shots',
  'elements',
])
export function hasGenerationBodyKeys(body: Record<string, unknown>): boolean {
  return (
    GENERATION_REQUIRED.every((key) => Object.hasOwn(body, key)) &&
    Object.keys(body).every((key) => GENERATION_ALLOWED.has(key))
  )
}

const controlKeys = ['sourceDraft', 'shots', 'elements']
export function requiresVideoVersion(input: unknown) {
  if (!isRecord(input) || !isRecord(input.generation)) return false
  const generation = input.generation
  return controlKeys.some((key) => Object.hasOwn(generation, key))
}
const unmapped = [
  ...controlKeys,
  'multiShot',
  'videoMultiPrompt',
  'videoElementList',
  'klingMultiPrompt',
  'klingElementList',
  'videoControls',
  'draftPromotion',
]
export function misplacedVideoControls(body: Record<string, unknown>) {
  if (body.kind !== 'video' && body.purpose !== 'video.generate' && body.purpose !== 'media.generate')
    return false
  return [body.input, body.parameters].some(
    (value) => isRecord(value) && unmapped.some((k) => Object.hasOwn(value, k)),
  )
}
function incompatibleLegacy(value: unknown): boolean {
  if (!isRecord(value)) return false
  if (
    ['videoControls', 'sourceDraft', 'shots', 'elements', 'draftPromotion'].some((k) =>
      Object.hasOwn(value, k),
    )
  )
    return true
  if (isRecord(value.generation) && Object.hasOwn(value.generation, 'videoControls')) return true
  if (isRecord(value.output) && Object.hasOwn(value.output, 'draftPromotion')) return true
  return requiresVideoVersion(value) || requiresVideoVersion(value.input)
}
function legacyEntry(value: unknown) {
  return (
    incompatibleLegacy(value) || (isRecord(value) && [value.config, value.draft].some(incompatibleLegacy))
  )
}
export function legacyFields(value: Record<string, unknown>) {
  return (
    [value, value.invocation, value.profile, value.version, value.quote].some(legacyEntry) ||
    [value.profiles, value.versions].some((rows) => Array.isArray(rows) && rows.some(legacyEntry))
  )
}

export function validPromotionReceipt(invocation: Record<string, unknown>) {
  const output = invocation.output
  if (!isRecord(output) || !Object.hasOwn(output, 'draftPromotion')) return true
  const promotion = parsePromotion(output.draftPromotion)
  if (!promotion || invocation.invocationId !== promotion.invocationId || output.kind !== 'video')
    return false
  const items = output.artifacts
  return (
    Array.isArray(items) &&
    items.length === 1 &&
    isRecord(items[0]) &&
    items[0].platformVersionId === promotion.platformVersionId
  )
}

function parseShots(raw: unknown) {
  if (!Array.isArray(raw) || !raw.length) return
  const shots: Shot[] = []
  for (const row of raw) {
    if (!isRecord(row) || !hasExactKeys(row, ['prompt', 'durationSec'])) return
    if (typeof row.prompt !== 'string' || !row.prompt.trim() || !positive(row.durationSec)) return
    shots.push({ prompt: row.prompt, durationSec: row.durationSec })
  }
  return { shots }
}
function videoMode(refs: readonly { role: string }[]) {
  if (!refs.length) return 'text2video'
  const first = refs.some((r) => r.role === 'first_frame')
  const last = refs.some((r) => r.role === 'last_frame')
  if (!first && !last) return 'multimodal2video'
  if (!first || refs.length !== (last ? 2 : 1)) return ''
  return last ? 'frames2video' : 'image2video'
}
type ControlledVideo = VideoInput & {
  references: readonly { role: string }[]
  parameters: Record<string, unknown>
}
export function controlIssue(
  config: { videoControls?: VideoControls; maxReferences: number } | undefined,
  input: ControlledVideo,
  media: readonly string[],
) {
  const controls = config?.videoControls
  if (input.elements)
    return elementIssue(controls?.elements, input, input.elements, media, config?.maxReferences ?? 0)
  if (!input.shots) return
  const limits = controls?.shots
  if (!limits || !limits.modes.includes(videoMode(input.references))) return '当前档案或参考模式未授权分镜'
  return shotIssue(input.shots, limits, input.parameters.durationSec)
}
function shotIssue(shots: Shot[], limits: ShotLimits, total: unknown) {
  if (shots.length > limits.maxCount) return '分镜数量超出上限'
  let sum = 0
  for (const [i, shot] of shots.entries()) {
    if (shot.durationSec < limits.minDurationSec || shot.durationSec > limits.maxDurationSec)
      return '第 ' + (i + 1) + ' 镜时长超出档案范围'
    sum += shot.durationSec
  }
  if (sum > limits.maxTotalDurationSec || sum !== total) return '镜头时长之和超限或与视频总时长不一致'
  return undefined
}

function nonBlank(value: unknown): value is string {
  return typeof value === 'string' && !!value.trim()
}
function refsOf(value: unknown) {
  if (!Array.isArray(value) || !value.length || value.length > 8) return
  const references: ElementRef[] = []
  for (const ref of value) {
    if (!isRecord(ref) || !hasExactKeys(ref, ['assetId', 'versionId'])) return
    if (
      !matchesPattern(ref.assetId, MP005_PATTERNS.profileKey) ||
      !matchesPattern(ref.versionId, MP005_PATTERNS.profileKey)
    )
      return
    references.push({ assetId: ref.assetId, versionId: ref.versionId })
  }
  return references
}
function readElement(value: unknown) {
  if (!isRecord(value) || !nonBlank(value.name) || !nonBlank(value.role)) return
  const { name, role, description } = value
  if (description !== undefined && !nonBlank(description)) return
  if (Object.keys(value).some((k) => !['name', 'role', 'description', 'references'].includes(k))) return
  const references = refsOf(value.references)
  if (references) return { name, role, ...(description !== undefined && { description }), references }
  return undefined
}
function parseElements(raw: unknown) {
  if (!Array.isArray(raw) || !raw.length || raw.length > 8) return
  const elements: VideoElement[] = []
  for (const item of raw) {
    const parsed = readElement(item)
    if (!parsed) return
    elements.push(parsed)
  }
  return { elements }
}
function elementIssue(
  limits: ElementLimits | undefined,
  input: ControlledVideo,
  items: VideoElement[],
  media: readonly string[],
  max: number,
) {
  if (!limits || !limits.modes.includes(videoMode(input.references))) return '当前档案或参考模式不支持元素'
  if (items.length > limits.maxCount) return '元素数量超限'
  let offset = input.references.length
  for (const [index, item] of items.entries()) {
    const label = '第 ' + (index + 1) + ' 个元素'
    if (!limits.roles.includes(item.role)) return label + '角色未授权'
    if (item.references.length > limits.maxReferencesPerElement) return label + '参考数量超限'
    for (const _ref of item.references) {
      if (++offset > max) return label + '超出总参考数量'
      if (!limits.mediaKinds.some((k) => media[offset - 1]?.startsWith(k + '/')))
        return label + '素材类别不支持'
    }
  }
  return undefined
}
