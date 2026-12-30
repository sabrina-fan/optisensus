import { parseCardLook, type AnimationLook } from './card-look.ts'
import { createHash } from 'node:crypto'
import { parseCardLayout, type CardLayout } from './card-layout.ts'
import { renderFail } from './errors.ts'
import { RENDER_ENGINES, type RenderEngineId } from './license.ts'
import {
  findRenderTemplate,
  findRenderTemplateById,
  fontManifestEntry,
  type RenderAudioMode,
  type RenderInputKind,
  type RenderTemplate,
} from './templates.ts'

export const RENDER_RECIPE_FORMAT = 'optisensus.render-recipe@1'
const RENDER_RECIPE_VERSION = 1
export const RENDER_MAX_FRAGMENT_BYTES = 200_000

export const RENDER_LIMITS = {
  minDimension: 64,
  maxWidth: 1920,
  maxHeight: 1080,
  maxPixels: 1920 * 1080,
  maxFps: 60,
  maxFrames: 300,
  maxDurationSeconds: 10,
  maxImageBytes: 8 * 1024 * 1024,
  maxVideoBytes: 32 * 1024 * 1024,
  maxTitleChars: 60,
  minTimeoutMs: 10,
  maxTimeoutMs: 120_000,
  defaultTimeoutMs: 30_000,
} as const

export type RenderInputSpec = {
  path: string
  sha256: string
  bytes: number
  kind: RenderInputKind
}

type RenderOutputSpec = {
  width: number
  height: number
  fps: number
  frames: number
}

export type RenderRecipe = {
  format: typeof RENDER_RECIPE_FORMAT
  version: typeof RENDER_RECIPE_VERSION
  engine: RenderEngineId
  template: { id: string; version: number }
  input: RenderInputSpec
  output: RenderOutputSpec
  audio: { mode: RenderAudioMode }
  timeoutMs: number
  font?: { family: string }
  look?: AnimationLook
  layout?: CardLayout
  title?: string
  fragment?: string
}

type RecordValue = Record<string, unknown>

function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function assertRecord(value: unknown, label: string): RecordValue {
  if (!isRecord(value)) renderFail('RENDER_RECIPE_INVALID', `${label} 必须为对象`, `FIELD:${label}`)
  return value
}

function assertKeys(
  record: RecordValue,
  required: readonly string[],
  optional: readonly string[],
  label: string,
): void {
  for (const key of Object.keys(record)) {
    if (!required.includes(key) && !optional.includes(key)) {
      renderFail('RENDER_RECIPE_INVALID', `${label} 含未知字段 ${key}`, `UNKNOWN:${label}.${key}`)
    }
  }
  for (const key of required) {
    if (!Object.hasOwn(record, key)) {
      renderFail('RENDER_RECIPE_INVALID', `${label} 缺少字段 ${key}`, `MISSING:${label}.${key}`)
    }
  }
}

function integerField(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    renderFail('RENDER_RECIPE_INVALID', `${label} 必须为整数`, `FIELD:${label}`)
  }
  return value
}

function boundedInt(value: unknown, label: string, min: number, max: number): number {
  const parsed = integerField(value, label)
  if (parsed < min || parsed > max) {
    renderFail('RENDER_RECIPE_INVALID', `${label} 超出允许范围 ${min}..${max}`, `RANGE:${label}`)
  }
  return parsed
}

const SAFE_RELATIVE_PATH = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/u

export function assertRecipeRelativePath(value: unknown, label = 'input.path'): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > 200 ||
    value.includes('\\') ||
    value.includes('\0') ||
    value.startsWith('/') ||
    value.split('/').some((segment) => segment === '.' || segment === '..') ||
    !SAFE_RELATIVE_PATH.test(value)
  ) {
    renderFail('RENDER_PATH_FORBIDDEN', `${label} 必须是安全的相对路径`, `PATH:${label}`)
  }
  return value
}

function parseIdentity(value: RecordValue): {
  engine: RenderEngineId
  templateId: string
  templateVersion: number
} {
  if (value.format !== RENDER_RECIPE_FORMAT) {
    renderFail('RENDER_VERSION_MISMATCH', '配方格式版本不匹配', `FORMAT:${String(value.format)}`)
  }
  if (value.version !== RENDER_RECIPE_VERSION) {
    renderFail('RENDER_VERSION_MISMATCH', '配方版本不受支持', `VERSION:${String(value.version)}`)
  }
  if (typeof value.engine !== 'string' || !(RENDER_ENGINES as readonly string[]).includes(value.engine)) {
    renderFail('RENDER_RECIPE_INVALID', '配方引擎不合法', `FIELD:engine`)
  }
  const template = assertRecord(value.template, 'template')
  assertKeys(template, ['id', 'version'], [], 'template')
  if (typeof template.id !== 'string' || template.id.length === 0 || template.id.length > 60) {
    renderFail('RENDER_RECIPE_INVALID', 'template.id 不合法', 'FIELD:template.id')
  }
  if (!Number.isSafeInteger(template.version) || (template.version as number) < 1) {
    renderFail('RENDER_RECIPE_INVALID', 'template.version 必须为正整数', 'FIELD:template.version')
  }
  return {
    engine: value.engine as RenderEngineId,
    templateId: template.id,
    templateVersion: template.version as number,
  }
}

function resolveTemplate(identity: ReturnType<typeof parseIdentity>): RenderTemplate {
  const template = findRenderTemplate(identity.templateId, identity.templateVersion)
  if (template === undefined) {
    if (findRenderTemplateById(identity.templateId) !== undefined) {
      renderFail('RENDER_VERSION_MISMATCH', '模板版本不受支持', `TEMPLATE_VERSION:${identity.templateId}`)
    }
    renderFail(
      'RENDER_TEMPLATE_INVALID',
      `未知渲染模板 ${identity.templateId}`,
      `TEMPLATE:${identity.templateId}`,
    )
  }
  if (template.engine !== identity.engine) {
    renderFail('RENDER_TEMPLATE_INVALID', '模板与引擎不匹配', `TEMPLATE_ENGINE:${template.id}`)
  }
  return template
}

const SHA256_HEX = /^[0-9a-f]{64}$/u

function parseInput(value: unknown): RenderInputSpec {
  const input = assertRecord(value, 'input')
  assertKeys(input, ['path', 'sha256', 'bytes', 'kind'], [], 'input')
  if (input.kind !== 'image' && input.kind !== 'video') {
    renderFail('RENDER_RECIPE_INVALID', 'input.kind 必须为 image 或 video', 'FIELD:input.kind')
  }
  const kind = input.kind
  const path = assertRecipeRelativePath(input.path)
  if (typeof input.sha256 !== 'string' || !SHA256_HEX.test(input.sha256)) {
    renderFail('RENDER_RECIPE_INVALID', 'input.sha256 必须为 64 位小写十六进制', 'FIELD:input.sha256')
  }
  const maxBytes = kind === 'image' ? RENDER_LIMITS.maxImageBytes : RENDER_LIMITS.maxVideoBytes
  const bytes = integerField(input.bytes, 'input.bytes')
  if (bytes <= 0) renderFail('RENDER_RECIPE_INVALID', 'input.bytes 必须为正整数', 'FIELD:input.bytes')
  if (bytes > maxBytes) {
    renderFail('RENDER_INPUT_TOO_LARGE', '输入文件超过大小上限', `MAX_BYTES:${maxBytes}`)
  }
  return { path, sha256: input.sha256, bytes, kind }
}

function parseOutput(value: unknown): RenderOutputSpec {
  const output = assertRecord(value, 'output')
  assertKeys(output, ['width', 'height', 'fps', 'frames'], [], 'output')
  const width = boundedInt(output.width, 'output.width', RENDER_LIMITS.minDimension, RENDER_LIMITS.maxWidth)
  const height = boundedInt(
    output.height,
    'output.height',
    RENDER_LIMITS.minDimension,
    RENDER_LIMITS.maxHeight,
  )
  if (width % 2 !== 0 || height % 2 !== 0) {
    renderFail('RENDER_RECIPE_INVALID', '输出宽高必须为偶数', 'FIELD:output.dimensions')
  }
  if (width * height > RENDER_LIMITS.maxPixels) {
    renderFail('RENDER_RECIPE_INVALID', '输出像素超过上限', 'RANGE:output.pixels')
  }
  const fps = boundedInt(output.fps, 'output.fps', 1, RENDER_LIMITS.maxFps)
  const frames = boundedInt(output.frames, 'output.frames', 1, RENDER_LIMITS.maxFrames)
  if (frames / fps > RENDER_LIMITS.maxDurationSeconds + 1e-9) {
    renderFail('RENDER_RECIPE_INVALID', '输出时长超过上限', 'RANGE:output.duration')
  }
  return { width, height, fps, frames }
}

function parseAudio(value: unknown): { mode: RenderAudioMode } {
  const audio = assertRecord(value, 'audio')
  assertKeys(audio, ['mode'], [], 'audio')
  if (audio.mode !== 'silent' && audio.mode !== 'source') {
    renderFail('RENDER_RECIPE_INVALID', 'audio.mode 必须为 silent 或 source', 'FIELD:audio.mode')
  }
  return { mode: audio.mode }
}

function parseTimeout(value: unknown): number {
  if (value === undefined) return RENDER_LIMITS.defaultTimeoutMs
  return boundedInt(value, 'timeoutMs', RENDER_LIMITS.minTimeoutMs, RENDER_LIMITS.maxTimeoutMs)
}

const FONT_FAMILY = /^[A-Za-z0-9][A-Za-z0-9 -]{0,79}$/u

function parseFont(value: unknown): { family: string } {
  const font = assertRecord(value, 'font')
  assertKeys(font, ['family'], [], 'font')
  if (typeof font.family !== 'string' || !FONT_FAMILY.test(font.family)) {
    renderFail('RENDER_RECIPE_INVALID', 'font.family 不合法', 'FIELD:font.family')
  }
  const manifest = fontManifestEntry(font.family)
  if (manifest === undefined || !manifest.approved) {
    renderFail('RENDER_FONT_FORBIDDEN', `字体未获准用于渲染：${font.family}`, `FONT:${font.family}`)
  }
  return { family: font.family }
}

function hasForbiddenTitleChar(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f || char === '<' || char === '>') return true
  }
  return false
}

function parseTitle(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.trim().length === 0 ||
    Array.from(value).length > RENDER_LIMITS.maxTitleChars ||
    hasForbiddenTitleChar(value)
  ) {
    renderFail('RENDER_RECIPE_INVALID', 'title 不合法', 'FIELD:title')
  }
  return value
}

function parseFragment(value: unknown): string {
  if (typeof value !== 'string' || Buffer.byteLength(value, 'utf8') > RENDER_MAX_FRAGMENT_BYTES) {
    renderFail('RENDER_RECIPE_INVALID', 'fragment 不合法或超过大小上限', 'FIELD:fragment')
  }
  return value
}

type SemanticParts = {
  input: RenderInputSpec
  audio: { mode: RenderAudioMode }
  font: { family: string } | undefined
  title: string | undefined
  fragment: string | undefined
}

function applyInputAudioRules(template: RenderTemplate, parts: SemanticParts): void {
  if (parts.input.kind !== template.inputKind) {
    renderFail('RENDER_RECIPE_INVALID', '输入类型与模板不匹配', `INPUT_KIND:${template.id}`)
  }
  if (!template.audioModes.includes(parts.audio.mode)) {
    renderFail('RENDER_RECIPE_INVALID', '音轨模式与模板不匹配', `AUDIO_MODE:${template.id}`)
  }
}

function applyFontRule(template: RenderTemplate, parts: SemanticParts): void {
  if (template.requiresFont && parts.font === undefined) {
    renderFail('RENDER_RECIPE_INVALID', '模板要求声明受控字体', 'MISSING:font')
  }
  if (!template.requiresFont && parts.font !== undefined) {
    renderFail('RENDER_RECIPE_INVALID', '模板不接受字体字段', 'UNKNOWN:font')
  }
}

function applyTitleRule(template: RenderTemplate, parts: SemanticParts): void {
  if (template.titleRequired && parts.title === undefined) {
    renderFail('RENDER_RECIPE_INVALID', '模板要求标题', 'MISSING:title')
  }
  if (!template.titleRequired && parts.title !== undefined) {
    renderFail('RENDER_RECIPE_INVALID', '模板不接受标题字段', 'UNKNOWN:title')
  }
}

function applyFragmentRule(template: RenderTemplate, parts: SemanticParts): void {
  if (!template.fragmentAllowed && parts.fragment !== undefined) {
    renderFail('RENDER_RECIPE_INVALID', '模板不接受动态片段', 'UNKNOWN:fragment')
  }
}

function applyTemplateRules(template: RenderTemplate, parts: SemanticParts): void {
  applyInputAudioRules(template, parts)
  applyFontRule(template, parts)
  applyTitleRule(template, parts)
  applyFragmentRule(template, parts)
}

function recipeLook(
  record: RecordValue,
  template: RenderTemplate,
  frames: number,
  audio: RenderRecipe['audio'],
) {
  const look = record.look === undefined ? undefined : parseCardLook(record.look, frames)
  if (look && template.id !== 'card') renderFail('RENDER_RECIPE_INVALID', '仅卡片可调整画面')
  if (template.id === 'card' && (audio.mode === 'source') !== Boolean(look?.original))
    renderFail('RENDER_RECIPE_INVALID', '原声绑定无效', 'AUDIO_MODE:card')
  return look
}

export function parseRecipe(value: unknown): RenderRecipe {
  const record = assertRecord(value, 'recipe')
  assertKeys(
    record,
    ['format', 'version', 'engine', 'template', 'input', 'output', 'audio'],
    ['font', 'title', 'fragment', 'timeoutMs', 'layout', 'look'],
    'recipe',
  )
  const identity = parseIdentity(record)
  const template = resolveTemplate(identity)
  const input = parseInput(record.input)
  const output = parseOutput(record.output)
  const audio = parseAudio(record.audio)
  const timeoutMs = parseTimeout(record.timeoutMs)
  const font = record.font === undefined ? undefined : parseFont(record.font)
  const title = record.title === undefined ? undefined : parseTitle(record.title)
  const fragment = record.fragment === undefined ? undefined : parseFragment(record.fragment)
  const look = recipeLook(record, template, output.frames, audio)
  applyTemplateRules(template, { input, audio, font, title, fragment })
  return {
    format: RENDER_RECIPE_FORMAT,
    version: RENDER_RECIPE_VERSION,
    engine: identity.engine,
    template: { id: identity.templateId, version: identity.templateVersion },
    input,
    output,
    audio,
    timeoutMs,
    ...(font === undefined ? {} : { font }),
    ...(look ? { look } : {}),
    ...(record.layout === undefined
      ? {}
      : { layout: parseCardLayout(assertRecord(record.layout, 'layout'), template.id) }),
    ...(title === undefined ? {} : { title }),
    ...(fragment === undefined ? {} : { fragment }),
  }
}

export function recipeDigest(recipe: RenderRecipe): string {
  return createHash('sha256').update(JSON.stringify(recipe)).digest('hex')
}

export function parseRenderRequestBody(body: unknown): unknown {
  if (!isRecord(body)) renderFail('INVALID_INPUT', '请求体必须为对象')
  const keys = Object.keys(body)
  if (keys.length !== 1 || keys[0] !== 'recipe') {
    renderFail('INVALID_INPUT', '请求体只接受 recipe 字段')
  }
  return body.recipe
}

export function parseAstRequestBody(body: unknown): string {
  if (!isRecord(body)) renderFail('INVALID_INPUT', '请求体必须为对象')
  const keys = Object.keys(body)
  if (keys.length !== 1 || keys[0] !== 'source' || typeof body.source !== 'string') {
    renderFail('INVALID_INPUT', '请求体只接受 source 字符串')
  }
  return body.source
}
