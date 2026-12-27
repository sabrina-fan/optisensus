import { PopostError } from './errors.ts'
import { POPOST_ENGINES } from './license.ts'
import type {
  DubSettings,
  PopostEngineId,
  PopostFormat,
  PopostScene,
  PopostSpec,
  PopostStyle,
  PopostVoiceSettings,
} from './types.ts'

type RecordValue = Record<string, unknown>

const KEY = /^[A-Za-z0-9._:-]{1,128}$/u
const FONT = /^[A-Za-z0-9 _.-]{1,64}$/u
const ASSET_ID = /^[A-Za-z0-9._:-]{1,128}$/u
const FORBIDDEN_KEYS = new Set([
  'localPath',
  'localDirectory',
  'localDir',
  'outputDirectory',
  'outputDir',
  'savePath',
  'saveDirectory',
  'directory',
  'desktopPath',
  'downloadDirectory',
  'path',
  'actorId',
  'role',
  'workspaceId',
  'ownerNamespace',
  'workspace_id',
  'owner_namespace',
  'projectId',
  'workbench',
  'userId',
  'user_id',
  'ownerUserId',
  'clientId',
  'tenantId',
  'namespace',
  'environment',
])
const LIMITS = {
  minSize: 64,
  maxSize: 1920,
  maxPixels: 2_073_600,
  maxScenes: 12,
  minSeconds: 0.5,
  maxSeconds: 30,
  maxHeading: 120,
  maxBody: 600,
  maxNarration: 2000,
  maxScript: 4000,
  maxParameters: 4096,
} as const

export type CreateProjectInput = { requestKey: string; name: string; spec: PopostSpec }
export type PatchProjectInput = { expectedVersion: number; name?: string; spec?: PopostSpec }
export type RenderRequestInput = { requestKey: string; engine: PopostEngineId; version: number | null }

function invalid(message = '请求参数不合法'): never {
  throw new PopostError('POPOST_INVALID_INPUT', message)
}

function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function assertNoForbiddenKeys(value: unknown, depth: number): void {
  if (depth > 5) invalid('嵌套层级过深')
  if (Array.isArray(value)) {
    for (const item of value) assertNoForbiddenKeys(item, depth + 1)
    return
  }
  if (!isRecord(value)) return
  for (const [key, entry] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) invalid()
    assertNoForbiddenKeys(entry, depth + 1)
  }
}

function recordOf(value: unknown, allowed: readonly string[], required: readonly string[] = []): RecordValue {
  if (!isRecord(value)) invalid()
  assertNoForbiddenKeys(value, 0)
  if (Object.keys(value).some((key) => !allowed.includes(key))) invalid()
  if (required.some((key) => !Object.hasOwn(value, key))) invalid()
  return value
}

function hasControl(value: string, multiline: boolean): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (multiline && (code === 0x0a || code === 0x09)) continue
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function textOf(
  value: unknown,
  options: { min: number; max: number; multiline?: boolean; label: string },
): string {
  if (typeof value !== 'string') invalid(`${options.label} 必须为字符串`)
  const trimmed = value.trim()
  if (trimmed.length < options.min || trimmed.length > options.max) invalid(`${options.label} 长度不合法`)
  if (hasControl(trimmed, options.multiline === true)) invalid(`${options.label} 含非法字符`)
  return trimmed
}

function keyOf(value: unknown): string {
  if (typeof value !== 'string' || !KEY.test(value)) invalid()
  return value
}

function nullableKey(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string' || !ASSET_ID.test(value)) invalid()
  return value
}

function positiveInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > 1_000_000) {
    invalid()
  }
  return value
}

function sizeValue(value: unknown, fallback: number): number {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) invalid('尺寸必须为整数')
  if (value < LIMITS.minSize || value > LIMITS.maxSize || value % 2 !== 0)
    invalid('尺寸必须为偶数且在允许范围')
  return value
}

function formatOf(value: unknown): PopostFormat {
  if (value === undefined) return 'video'
  if (value !== 'video' && value !== 'graphic') invalid('仅支持 video 或 graphic 格式')
  return value
}

function styleOf(value: unknown): PopostStyle {
  if (value === undefined) return 'dissolve'
  if (value !== 'dissolve' && value !== 'signal') invalid('转场样式仅支持 dissolve 或 signal')
  return value
}

function fontOf(value: unknown): string {
  if (value === undefined) return 'Noto Sans CJK SC'
  if (typeof value !== 'string' || !FONT.test(value)) invalid('字体名称不合法')
  return value
}

function scriptOf(value: unknown): string | null {
  if (value === undefined || value === null) return null
  return textOf(value, { min: 0, max: LIMITS.maxScript, multiline: true, label: '图文说明' })
}

function secondsOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid('时长必须为数字')
  if (value < LIMITS.minSeconds || value > LIMITS.maxSeconds) invalid('时长必须在 0.5 到 30 秒之间')
  return Math.round(value * 1000) / 1000
}

function parametersOf(value: unknown): Record<string, unknown> {
  if (value === undefined) return {}
  if (!isRecord(value)) invalid('语音参数必须为对象')
  assertNoForbiddenKeys(value, 0)
  if (JSON.stringify(value).length > LIMITS.maxParameters) invalid('语音参数过大')
  return value
}

function disabledVoiceOf(
  record: Record<string, unknown>,
  parameters: Record<string, unknown>,
): PopostVoiceSettings {
  if (record.voice !== undefined && record.voice !== null) invalid('关闭旁白时不能指定音色')
  if (record.profileKey !== undefined && record.profileKey !== null) invalid('关闭旁白时不能指定模型配置')
  return { enabled: false, voice: null, profileKey: null, parameters }
}

function enabledVoiceOf(
  record: Record<string, unknown>,
  parameters: Record<string, unknown>,
): PopostVoiceSettings {
  if (typeof record.voice !== 'string' || !KEY.test(record.voice)) invalid('开启旁白需要授权音色')
  if (typeof record.profileKey !== 'string' || !KEY.test(record.profileKey)) invalid('开启旁白需要模型配置')
  return { enabled: true, voice: record.voice, profileKey: record.profileKey, parameters }
}

export function voiceOf(value: unknown): PopostVoiceSettings {
  const record = recordOf(value, ['enabled', 'voice', 'profileKey', 'parameters'], ['enabled'])
  if (typeof record.enabled !== 'boolean') invalid('voice.enabled 必须为布尔值')
  const parameters = parametersOf(record.parameters)
  return record.enabled ? enabledVoiceOf(record, parameters) : disabledVoiceOf(record, parameters)
}

function sceneOf(value: unknown): PopostScene {
  const record = recordOf(
    value,
    ['heading', 'body', 'narration', 'seconds', 'visualVersionId', 'audioVersionId'],
    ['heading', 'seconds'],
  )
  const heading = textOf(record.heading, { min: 1, max: LIMITS.maxHeading, label: '镜头标题' })
  const body =
    record.body === undefined
      ? ''
      : textOf(record.body, { min: 0, max: LIMITS.maxBody, multiline: true, label: '镜头正文' })
  const rawNarration = record.narration
  let narration: string | null = null
  if (rawNarration !== undefined && rawNarration !== null) {
    const text = textOf(rawNarration, {
      min: 0,
      max: LIMITS.maxNarration,
      multiline: true,
      label: '镜头旁白',
    })
    narration = text.length > 0 ? text : null
  }
  return {
    heading,
    body,
    narration,
    seconds: secondsOf(record.seconds),
    visualVersionId: nullableKey(record.visualVersionId),
    audioVersionId: nullableKey(record.audioVersionId),
  }
}

function scenesOf(value: unknown): PopostScene[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > LIMITS.maxScenes) {
    invalid('镜头数量必须在 1 到 12 之间')
  }
  return value.map(sceneOf)
}

function dubScene(scene: unknown): DubSettings['scene'] {
  if (scene !== 'Audio' && scene !== 'Music' && scene !== 'Drama' && scene !== 'Game' && scene !== 'Narrate')
    invalid()
  return scene
}

export function dubSettings(value: unknown): DubSettings {
  const r = recordOf(value, ['mode', 'scene', 'align', 'vadProfile', 'separationProfile'], [])
  const { mode = 'compatible', scene: rawScene = 'Audio', align = false } = r
  if (mode !== 'compatible' && mode !== 'separate') invalid()
  const scene = dubScene(rawScene)
  if (typeof align !== 'boolean') invalid()
  return {
    mode,
    scene,
    align,
    vadProfile: nullableKey(r.vadProfile),
    separationProfile: nullableKey(r.separationProfile),
  }
}

function dubOf(value: unknown, format: PopostFormat) {
  if (format !== 'video' || !isRecord(value)) invalid()
  const { sourceVersionId, volume, ...settings } = value
  if (typeof volume !== 'number' || !Number.isInteger(volume) || volume < 0 || volume > 100) invalid()
  const dub = dubSettings(settings)
  if (volume > 0 && dub.mode === 'separate' && !dub.separationProfile) invalid('请选择人声分离配置')
  return { ...dub, sourceVersionId: keyOf(sourceVersionId), volume }
}

function parseSpec(value: unknown): PopostSpec {
  const record = recordOf(
    value,
    ['format', 'width', 'height', 'fps', 'style', 'fontFamily', 'script', 'voice', 'scenes', 'dub'],
    ['scenes', 'voice'],
  )
  const format = formatOf(record.format)
  const defaultWidth = format === 'video' ? 720 : 1080
  const defaultHeight = format === 'video' ? 1280 : 1350
  const width = sizeValue(record.width, defaultWidth)
  const height = sizeValue(record.height, defaultHeight)
  if (width * height > LIMITS.maxPixels) invalid('画布像素超过上限')
  if (record.fps !== undefined && record.fps !== 30) invalid('帧率固定为 30')
  return {
    format,
    width,
    height,
    fps: 30,
    style: styleOf(record.style),
    fontFamily: fontOf(record.fontFamily),
    script: scriptOf(record.script),
    voice: voiceOf(record.voice),
    ...(record.dub === undefined ? {} : { dub: dubOf(record.dub, format) }),
    scenes: scenesOf(record.scenes),
  }
}

function nameOf(value: unknown): string {
  return textOf(value, { min: 1, max: 60, label: '工程名称' })
}

export function parseCreateProjectBody(body: unknown): CreateProjectInput {
  const record = recordOf(body, ['requestKey', 'name', 'spec'], ['requestKey', 'name', 'spec'])
  return {
    requestKey: keyOf(record.requestKey),
    name: nameOf(record.name),
    spec: parseSpec(record.spec),
  }
}

export function parsePatchProjectBody(body: unknown): PatchProjectInput {
  const record = recordOf(body, ['expectedVersion', 'name', 'spec'], ['expectedVersion'])
  if (!Object.hasOwn(record, 'name') && !Object.hasOwn(record, 'spec')) invalid('至少更新名称或场景')
  return {
    expectedVersion: positiveInt(record.expectedVersion),
    ...(Object.hasOwn(record, 'name') ? { name: nameOf(record.name) } : {}),
    ...(Object.hasOwn(record, 'spec') ? { spec: parseSpec(record.spec) } : {}),
  }
}

function engineOf(value: unknown): PopostEngineId {
  if (value === undefined) return 'self'
  const match = POPOST_ENGINES.find((engine) => engine.id === value)
  if (match === undefined) invalid('不支持的渲染引擎')
  return match.id
}

function parseRenderRequest(body: unknown): RenderRequestInput {
  const record = recordOf(body, ['requestKey', 'engine', 'version'], ['requestKey'])
  return {
    requestKey: keyOf(record.requestKey),
    engine: engineOf(record.engine),
    version: record.version === undefined ? null : positiveInt(record.version),
  }
}

export function parsePreviewBody(body: unknown): RenderRequestInput {
  return parseRenderRequest(body)
}

export function parseRenderBody(body: unknown): RenderRequestInput {
  return parseRenderRequest(body)
}

export function parseEmptyBody(body: unknown): void {
  if (body !== undefined && body !== null && !isRecord(body)) invalid()
  if (isRecord(body) && Object.keys(body).length > 0) invalid()
  if (isRecord(body)) assertNoForbiddenKeys(body, 0)
}
