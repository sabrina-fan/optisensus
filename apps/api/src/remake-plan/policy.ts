import { dubSettings, voiceOf } from '../popost/policy.ts'
import { POPOST_ENGINES } from '../popost/license.ts'
import type { PopostEngineId } from '../popost/types.ts'
import { RemakePlanError } from './errors.ts'
import type {
  RemakeAudioConfig,
  RemakeCameraMode,
  RemakeDirection,
  RemakeReviewStatus,
  RemakeShotPatch,
  RemakeShotReplacement,
  RemakeTransitionKind,
} from './types.ts'

type RecordValue = Record<string, unknown>

const ID = /^[A-Za-z0-9._:-]{1,128}$/u
const SHA = /^[0-9a-f]{64}$/u
const FONT = /^[A-Za-z0-9 _.-]{1,64}$/u
const CAMERAS: readonly RemakeCameraMode[] = [
  'follow',
  'fixed',
  'push',
  'pull',
  'left',
  'right',
  'up',
  'down',
]
const TRANSITIONS: readonly RemakeTransitionKind[] = ['cut', 'dissolve', 'fade', 'wipe', 'slide', 'zoom']
const DIRECTIONS: readonly RemakeDirection[] = ['left', 'right', 'up', 'down']
const REVIEWS: readonly RemakeReviewStatus[] = ['pending', 'approved', 'flagged']
const FORBIDDEN_KEYS = new Set([
  'localPath',
  'localDirectory',
  'outputDirectory',
  'outputDir',
  'savePath',
  'path',
  'actorId',
  'role',
  'workspaceId',
  'ownerNamespace',
  'projectId',
  'workbench',
  'userId',
  'clientId',
  'tenantId',
  'namespace',
  'environment',
])

function invalid(message = '复刻计划参数不合法'): never {
  throw new RemakePlanError('REMAKE_PLAN_INVALID_INPUT', message)
}

function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function assertSafeKeys(value: unknown, depth = 0): void {
  if (depth > 5) invalid('嵌套层级过深')
  if (Array.isArray(value)) {
    for (const item of value) assertSafeKeys(item, depth + 1)
    return
  }
  if (!isRecord(value)) return
  for (const [key, entry] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(key)) invalid('请求包含禁止字段')
    assertSafeKeys(entry, depth + 1)
  }
}

function recordOf(value: unknown, allowed: readonly string[], required: readonly string[] = []): RecordValue {
  if (!isRecord(value)) invalid()
  assertSafeKeys(value)
  if (Object.keys(value).some((key) => !allowed.includes(key))) invalid('请求包含未知字段')
  if (required.some((key) => !Object.hasOwn(value, key))) invalid('请求缺少必需字段')
  return value
}

function idOf(value: unknown, label = '标识'): string {
  if (typeof value !== 'string' || !ID.test(value)) invalid(`${label}格式无效`)
  return value
}

function textOf(value: unknown, max: number, min = 0): string {
  if (typeof value !== 'string') invalid('文本字段无效')
  const trimmed = value.trim()
  if (trimmed.length < min || trimmed.length > max) invalid('文本长度超出范围')
  return trimmed
}

function intIn(value: unknown, min: number, max: number, label: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
    invalid(`${label}必须为 ${min} 到 ${max} 的整数`)
  }
  return value
}

function enumOf<T extends string>(value: unknown, list: readonly T[], label: string): T {
  const found = list.find((item) => item === value)
  if (found === undefined) invalid(`${label}不受支持`)
  return found
}

function cutsOf(value: unknown): number[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length > 59) invalid('切点数量超出上限')
  const result = value.map((item) => intIn(item, 1, 5399, '切点帧'))
  for (let index = 1; index < result.length; index += 1) {
    if (result[index]! <= result[index - 1]!) invalid('切点必须严格递增')
  }
  return result
}

export type CreatePlanInput = {
  readonly requestKey: string
  readonly referenceId: string
  readonly name: string
  readonly fontFamily: string
  readonly cuts?: readonly number[]
  readonly depthJobId?: string
  readonly requireDepth: boolean
  readonly speechProfileKey?: string
  readonly ocrProfileKey?: string
  readonly speechOptions?: Record<string, unknown>
}

function optionalIdOf(value: unknown, label: string): string | undefined {
  return value === undefined ? undefined : idOf(value, label)
}

function optionalBoolOf(value: unknown, label: string): boolean | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'boolean') invalid(`${label} 必须为布尔值`)
  return value
}

function optionalRecordOf(value: unknown, label: string): Record<string, unknown> | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value)) invalid(`${label} 必须为对象`)
  return value
}

function optionalFontOf(value: unknown): string | undefined {
  if (value === undefined) return undefined
  const font = textOf(value, 64, 1)
  if (!FONT.test(font)) invalid('字体名称不合法')
  return font
}

function optionalAnalysisFields(record: RecordValue): {
  cuts?: readonly number[]
  requireDepth: boolean
  speechProfileKey?: string
  ocrProfileKey?: string
  speechOptions?: Record<string, unknown>
} {
  const cuts = cutsOf(record.cuts)
  const speechProfileKey = optionalIdOf(record.speechProfileKey, 'speechProfileKey')
  const ocrProfileKey = optionalIdOf(record.ocrProfileKey, 'ocrProfileKey')
  const speechOptions = optionalRecordOf(record.speechOptions, 'speechOptions')
  return {
    ...(cuts === undefined ? {} : { cuts }),
    requireDepth: optionalBoolOf(record.requireDepth, 'requireDepth') === true,
    ...(speechProfileKey === undefined ? {} : { speechProfileKey }),
    ...(ocrProfileKey === undefined ? {} : { ocrProfileKey }),
    ...(speechOptions === undefined ? {} : { speechOptions }),
  }
}

export function parseCreatePlanBody(body: unknown): CreatePlanInput {
  const record = recordOf(
    body,
    [
      'requestKey',
      'referenceId',
      'name',
      'fontFamily',
      'cuts',
      'depthJobId',
      'requireDepth',
      'speechProfileKey',
      'ocrProfileKey',
      'speechOptions',
    ],
    ['requestKey', 'referenceId', 'name'],
  )
  const fontFamily = optionalFontOf(record.fontFamily) ?? 'Noto Sans CJK SC'
  const depthJobId = optionalIdOf(record.depthJobId, 'depthJobId')
  return {
    requestKey: idOf(record.requestKey, 'requestKey'),
    referenceId: idOf(record.referenceId, 'referenceId'),
    name: textOf(record.name, 80, 1),
    fontFamily,
    ...(depthJobId === undefined ? {} : { depthJobId }),
    ...optionalAnalysisFields(record),
  }
}

function replacementOf(value: unknown): RemakeShotReplacement | null {
  if (value === null) return null
  const record = recordOf(
    value,
    ['assetId', 'versionId', 'objectVersion', 'sha256', 'contentType', 'fileName', 'kind'],
    ['assetId', 'versionId'],
  )
  const sha256 =
    record.sha256 === undefined
      ? ''
      : typeof record.sha256 === 'string' && SHA.test(record.sha256)
        ? record.sha256
        : invalid('替换素材摘要无效')
  const kind =
    record.kind === undefined ? 'image' : enumOf(record.kind, ['image', 'video'] as const, '素材类型')
  return {
    assetId: idOf(record.assetId, 'assetId'),
    versionId: idOf(record.versionId, 'versionId'),
    objectVersion:
      record.objectVersion === undefined
        ? idOf(record.versionId, 'versionId')
        : idOf(record.objectVersion, 'objectVersion'),
    sha256,
    contentType: record.contentType === undefined ? '' : textOf(record.contentType, 120, 1),
    fileName: record.fileName === undefined ? 'replacement' : textOf(record.fileName, 160, 1),
    kind,
  }
}

function optionalEnumOf<T extends string>(value: unknown, list: readonly T[], label: string): T | undefined {
  return value === undefined ? undefined : enumOf(value, list, label)
}

function optionalIntIn(value: unknown, min: number, max: number, label: string): number | undefined {
  return value === undefined ? undefined : intIn(value, min, max, label)
}

function optionalTextOf(value: unknown, max: number): string | undefined {
  return value === undefined ? undefined : textOf(value, max)
}

function shotPatchOf(value: unknown): RemakeShotPatch {
  const record = recordOf(
    value,
    [
      'index',
      'replacement',
      'camera',
      'amount',
      'transition',
      'transitionFrames',
      'direction',
      'heading',
      'body',
      'hideText',
    ],
    ['index'],
  )
  const camera = optionalEnumOf(record.camera, CAMERAS, '运镜方式')
  const amount = optionalIntIn(record.amount, 0, 100, '运镜幅度')
  const transition = optionalEnumOf(record.transition, TRANSITIONS, '转场类型')
  const transitionFrames = optionalIntIn(record.transitionFrames, 0, 30, '转场帧数')
  const direction = optionalEnumOf(record.direction, DIRECTIONS, '方向')
  const heading = optionalTextOf(record.heading, 120)
  const body = optionalTextOf(record.body, 600)
  const hideText = optionalBoolOf(record.hideText, 'hideText')
  return {
    index: intIn(record.index, 0, 59, '镜头序号'),
    ...(Object.hasOwn(record, 'replacement') ? { replacement: replacementOf(record.replacement) } : {}),
    ...(camera === undefined ? {} : { camera }),
    ...(amount === undefined ? {} : { amount }),
    ...(transition === undefined ? {} : { transition }),
    ...(transitionFrames === undefined ? {} : { transitionFrames }),
    ...(direction === undefined ? {} : { direction }),
    ...(heading === undefined ? {} : { heading }),
    ...(body === undefined ? {} : { body }),
    ...(hideText === undefined ? {} : { hideText }),
  }
}

function audioOf(value: unknown): RemakeAudioConfig {
  if (isRecord(value) && value.sound === 'dub') {
    const r = recordOf(value, ['sound', 'volume', 'dub', 'voice', 'recordings'], ['volume', 'dub', 'voice'])
    const recordings = r.recordings === undefined ? [] : r.recordings
    if (!Array.isArray(recordings) || recordings.length > 5400) invalid()
    try {
      const dub = dubSettings(r.dub)
      const volume = intIn(r.volume, 0, 100, '音量')
      if (volume > 0 && dub.mode === 'separate' && !dub.separationProfile) invalid()
      return {
        sound: 'dub',
        volume,
        dub,
        voice: voiceOf(r.voice),
        recordings: recordings.map((id: unknown) => (id === null ? null : idOf(id))),
      }
    } catch {
      invalid('换配音配置无效')
    }
  }
  const record = recordOf(value, ['sound', 'volume'], ['sound', 'volume'])
  return {
    sound: enumOf(record.sound, ['original', 'silent'] as const, '音轨模式'),
    volume: intIn(record.volume, 0, 100, '音量'),
  }
}

export type PatchPlanInput = {
  readonly expectedVersion: number
  readonly name?: string
  readonly fontFamily?: string
  readonly audio?: RemakeAudioConfig
  readonly shots?: readonly RemakeShotPatch[]
}

function parseShotPatches(value: unknown): RemakeShotPatch[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length === 0 || value.length > 60) {
    invalid('镜头更新列表不合法')
  }
  return value.map(shotPatchOf)
}

export function parsePatchPlanBody(body: unknown): PatchPlanInput {
  const record = recordOf(
    body,
    ['expectedVersion', 'name', 'fontFamily', 'audio', 'shots'],
    ['expectedVersion'],
  )
  if (!['name', 'fontFamily', 'audio', 'shots'].some((key) => Object.hasOwn(record, key))) {
    invalid('请至少提供一项修改')
  }
  const fontFamily = optionalFontOf(record.fontFamily)
  const shots = parseShotPatches(record.shots)
  const name = record.name === undefined ? undefined : textOf(record.name, 80, 1)
  return {
    expectedVersion: intIn(record.expectedVersion, 1, 1_000_000, 'expectedVersion'),
    ...(name === undefined ? {} : { name }),
    ...(fontFamily === undefined ? {} : { fontFamily }),
    ...(record.audio === undefined ? {} : { audio: audioOf(record.audio) }),
    ...(shots === undefined ? {} : { shots }),
  }
}

export type AnalyzePlanInput = {
  readonly cuts?: readonly number[]
  readonly depthJobId?: string | null
  readonly requireDepth: boolean
  readonly speechProfileKey?: string
  readonly ocrProfileKey?: string
  readonly speechOptions?: Record<string, unknown>
}

export function parseAnalyzePlanBody(body: unknown): AnalyzePlanInput {
  const record =
    body === undefined || body === null
      ? {}
      : recordOf(body, [
          'cuts',
          'depthJobId',
          'requireDepth',
          'speechProfileKey',
          'ocrProfileKey',
          'speechOptions',
        ])
  const depthJobId =
    record.depthJobId === undefined
      ? undefined
      : record.depthJobId === null
        ? null
        : idOf(record.depthJobId, 'depthJobId')
  return {
    ...(depthJobId === undefined ? {} : { depthJobId }),
    ...optionalAnalysisFields(record),
  }
}

export type ReviewShotInput = {
  readonly expectedVersion?: number
  readonly status: RemakeReviewStatus
  readonly note: string | null
}

export function parseReviewShotBody(body: unknown): ReviewShotInput {
  const record = recordOf(body, ['expectedVersion', 'status', 'note'], ['status'])
  return {
    ...(record.expectedVersion === undefined
      ? {}
      : { expectedVersion: intIn(record.expectedVersion, 1, 1_000_000, 'expectedVersion') }),
    status: enumOf(record.status, REVIEWS, '复核状态'),
    note: record.note === undefined || record.note === null ? null : textOf(record.note, 400),
  }
}

export type RunRequestInput = {
  readonly requestKey: string
  readonly engine: PopostEngineId
  readonly version: number | null
  readonly async: boolean
}

export function parseRunRequestBody(body: unknown): RunRequestInput {
  const record = recordOf(body, ['requestKey', 'engine', 'version', 'async'], ['requestKey'])
  const engine =
    record.engine === undefined
      ? 'self'
      : (POPOST_ENGINES.find((item) => item.id === record.engine)?.id ?? invalid('不支持的渲染引擎'))
  if (record.async !== undefined && typeof record.async !== 'boolean') invalid('async 必须为布尔值')
  return {
    requestKey: idOf(record.requestKey, 'requestKey'),
    engine,
    version: record.version === undefined ? null : intIn(record.version, 1, 1_000_000, 'version'),
    async: record.async === true,
  }
}

export function parseEmptyBody(body: unknown): void {
  if (body === undefined || body === null) return
  if (!isRecord(body)) invalid()
  assertSafeKeys(body)
  if (Object.keys(body).length > 0) invalid('此操作不接受参数')
}
