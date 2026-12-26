import { ScriptVideoError } from './errors.ts'
import { SECONDS_INVALID_MESSAGE } from './parser.ts'
import { SCRIPT_VIDEO_QUALITIES } from './settings.ts'
import type {
  ScriptRatio,
  ScriptRowSetting,
  ScriptSettings,
  ScriptTaskKind,
  ScriptVideoQuality,
} from './types.ts'

type RecordValue = Record<string, unknown>

const KEY = /^[A-Za-z0-9._:-]{1,128}$/u
const IDENTIFIER = /^[A-Za-z0-9._:-]{1,64}$/u
const PURPOSE = /^[a-zA-Z][a-zA-Z0-9._-]{0,63}$/u
const LOCAL_PATH_FIELDS = new Set([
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
])
const IDENTITY_FIELDS = new Set([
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
const SETTINGS_KEYS = [
  'shootingRequirements',
  'aiStoryboard',
  'autoGenerate',
  'storyboardProfileKey',
  'videoProfileKey',
  'videoQuality',
  'videoGenerateAudio',
  'videoWorkflowRef',
] as const

export type PreviewInput = {
  scriptsText: string
  rowSettings?: readonly (ScriptRowSetting | undefined)[]
  settings?: Partial<ScriptSettings>
}

export type CreateCopyInput = {
  requestKey: string
  name: string
  sourceExampleId?: string
  scriptsText?: string
  rowSettings?: readonly (ScriptRowSetting | undefined)[]
  settings?: Partial<ScriptSettings>
}

export type PatchCopyInput = {
  expectedVersion: number
  requestKey?: string
  name?: string
  scriptsText?: string
  rowSettings?: readonly (ScriptRowSetting | undefined)[]
  settings?: Partial<ScriptSettings>
}

export type RetryTasksInput = {
  requestKey?: string
  version?: number
  kind?: ScriptTaskKind
  itemKey?: string
  storyboardProfileKey?: string
  videoProfileKey?: string
}

function invalid(): never {
  throw new ScriptVideoError('SCRIPT_VIDEO_INVALID_INPUT', '请求参数不合法')
}

function isRecord(value: unknown): value is RecordValue {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function recordOf(body: unknown, allowed: readonly string[], required: readonly string[] = []): RecordValue {
  if (!isRecord(body)) invalid()
  const keys = Object.keys(body)
  if (keys.some((key) => LOCAL_PATH_FIELDS.has(key) || IDENTITY_FIELDS.has(key))) invalid()
  if (keys.some((key) => !allowed.includes(key))) invalid()
  if (required.some((key) => !Object.hasOwn(body, key))) invalid()
  return body
}

function hasForbiddenText(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code < 0x20 || code === 0x7f || value[index] === '<' || value[index] === '>') return true
  }
  return false
}

function hasForbiddenMultiline(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code === 0x09 || code === 0x0a || code === 0x0d) continue
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function boundedString(value: unknown, min: number, max: number): string {
  if (typeof value !== 'string') invalid()
  const trimmed = value.trim()
  if (trimmed.length < min || trimmed.length > max) invalid()
  if (hasForbiddenText(trimmed)) invalid()
  return trimmed
}

function profileValue(value: unknown): string | null {
  if (value === null) return null
  if (typeof value !== 'string' || !KEY.test(value)) invalid()
  return value
}

function qualityValue(value: unknown): ScriptVideoQuality {
  if (typeof value !== 'string' || !(SCRIPT_VIDEO_QUALITIES as readonly string[]).includes(value)) invalid()
  return value as ScriptVideoQuality
}

function ratioValue(value: unknown): ScriptRatio {
  if (value !== '9:16' && value !== '16:9') invalid()
  return value
}

function secondsValue(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) invalid()
  return value
}

function rowSettingOf(value: unknown): ScriptRowSetting | undefined {
  if (value === undefined || value === null) return undefined
  if (!isRecord(value)) invalid()
  const allowed = ['ratio', 'seconds', 'title']
  if (Object.keys(value).some((key) => !allowed.includes(key))) invalid()
  const setting: ScriptRowSetting = {}
  if (value.ratio !== undefined) setting.ratio = ratioValue(value.ratio)
  if (value.seconds !== undefined) setting.seconds = secondsValue(value.seconds)
  if (value.title !== undefined) setting.title = boundedString(value.title, 0, 30)
  return setting
}

function rowSettingsOf(value: unknown): ScriptRowSetting[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || value.length > 200) invalid()
  return value.map(rowSettingOf) as ScriptRowSetting[]
}

function multilineTextOf(value: unknown, max: number): string {
  if (typeof value !== 'string' || value.length > max) invalid()
  if (hasForbiddenMultiline(value)) invalid()
  return value
}

function booleanValue(value: unknown): boolean {
  if (typeof value !== 'boolean') invalid()
  return value
}

function nonNullProfileValue(value: unknown): string {
  const key = profileValue(value)
  if (key === null) invalid()
  return key
}

const SETTING_FIELDS: Record<(typeof SETTINGS_KEYS)[number], (value: unknown) => unknown> = {
  shootingRequirements: (value) => multilineTextOf(value, 2000),
  aiStoryboard: booleanValue,
  autoGenerate: booleanValue,
  storyboardProfileKey: profileValue,
  videoProfileKey: profileValue,
  videoQuality: qualityValue,
  videoGenerateAudio: booleanValue,
  videoWorkflowRef: (value) => {
    if (!isRecord(value)) return profileValue(value)
    const ref = recordOf(value, ['key', 'version'], ['key', 'version'])
    return { key: nonNullProfileValue(ref.key), version: nonNullProfileValue(ref.version) }
  },
}

function settingsOf(value: unknown): Partial<ScriptSettings> | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value)) invalid()
  const entries = Object.entries(value)
  if (entries.some(([key]) => !Object.hasOwn(SETTING_FIELDS, key))) invalid()
  const settings: Partial<ScriptSettings> = {}
  for (const [key, raw] of entries) {
    if (raw === undefined) continue
    const parsed = SETTING_FIELDS[key as keyof typeof SETTING_FIELDS](raw)
    Object.assign(settings, { [key]: parsed })
  }
  return settings
}

function scriptsTextOf(value: unknown): string {
  if (typeof value !== 'string' || value.length > 50_000) invalid()
  return value
}

function requestKeyOf(value: unknown): string {
  if (typeof value !== 'string' || !KEY.test(value)) invalid()
  return value
}

export function parsePreviewBody(body: unknown): PreviewInput {
  const record = recordOf(body, ['scriptsText', 'rowSettings', 'settings'], ['scriptsText'])
  const rowSettings = rowSettingsOf(record.rowSettings)
  const settings = settingsOf(record.settings)
  return {
    scriptsText: scriptsTextOf(record.scriptsText),
    ...(rowSettings === undefined ? {} : { rowSettings }),
    ...(settings === undefined ? {} : { settings }),
  }
}

export function parseCreateCopyBody(body: unknown): CreateCopyInput {
  const record = recordOf(
    body,
    ['requestKey', 'name', 'sourceExampleId', 'scriptsText', 'rowSettings', 'settings'],
    ['requestKey', 'name'],
  )
  const sourceExampleId =
    record.sourceExampleId === undefined ? undefined : boundedString(record.sourceExampleId, 1, 64)
  if (sourceExampleId !== undefined && !IDENTIFIER.test(sourceExampleId)) invalid()
  if (record.scriptsText === undefined && sourceExampleId === undefined) invalid()
  const rowSettings = rowSettingsOf(record.rowSettings)
  const settings = settingsOf(record.settings)
  return {
    requestKey: requestKeyOf(record.requestKey),
    name: boundedString(record.name, 1, 60),
    ...(sourceExampleId === undefined ? {} : { sourceExampleId }),
    ...(record.scriptsText === undefined ? {} : { scriptsText: scriptsTextOf(record.scriptsText) }),
    ...(rowSettings === undefined ? {} : { rowSettings }),
    ...(settings === undefined ? {} : { settings }),
  }
}

function expectedVersionOf(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) invalid()
  return value
}

function optionalOf<T>(value: unknown, parse: (raw: unknown) => T): T | undefined {
  return value === undefined ? undefined : parse(value)
}

export function parsePatchCopyBody(body: unknown): PatchCopyInput {
  const record = recordOf(
    body,
    ['expectedVersion', 'requestKey', 'name', 'scriptsText', 'rowSettings', 'settings'],
    ['expectedVersion'],
  )
  const requestKey = optionalOf(record.requestKey, requestKeyOf)
  const name = optionalOf(record.name, (value) => boundedString(value, 1, 60))
  const scriptsText = optionalOf(record.scriptsText, scriptsTextOf)
  const rowSettings = rowSettingsOf(record.rowSettings)
  const settings = settingsOf(record.settings)
  if ([requestKey, name, scriptsText, rowSettings, settings].every((value) => value === undefined)) invalid()
  return {
    expectedVersion: expectedVersionOf(record.expectedVersion),
    ...(requestKey === undefined ? {} : { requestKey }),
    ...(name === undefined ? {} : { name }),
    ...(scriptsText === undefined ? {} : { scriptsText }),
    ...(rowSettings === undefined ? {} : { rowSettings }),
    ...(settings === undefined ? {} : { settings }),
  }
}

export function assertValidSeconds(seconds: number[] | readonly number[]): void {
  for (const value of seconds) {
    if (!Number.isInteger(value) || value < 4 || value > 30) {
      throw new ScriptVideoError('SCRIPT_VIDEO_SECONDS_INVALID', SECONDS_INVALID_MESSAGE)
    }
  }
}

function taskKindOf(value: unknown): ScriptTaskKind {
  if (value !== 'storyboard' && value !== 'video') invalid()
  return value
}

function itemKeyOf(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{2,3}$/u.test(value)) invalid()
  return value
}

export function parseStopBody(body: unknown) {
  const record = recordOf(body, ['version', 'requestKey'], ['version', 'requestKey'])
  return { version: expectedVersionOf(record.version), requestKey: requestKeyOf(record.requestKey) }
}

export function parseRetryTasksBody(body: unknown): RetryTasksInput {
  const record = recordOf(body ?? {}, [
    'version',
    'requestKey',
    'kind',
    'itemKey',
    'storyboardProfileKey',
    'videoProfileKey',
  ])
  const version = optionalOf(record.version, expectedVersionOf)
  const kind = optionalOf(record.kind, taskKindOf)
  const itemKey = optionalOf(record.itemKey, itemKeyOf)
  const storyboardProfileKey = optionalOf(record.storyboardProfileKey, nonNullProfileValue)
  const videoProfileKey = optionalOf(record.videoProfileKey, nonNullProfileValue)
  return {
    ...(record.requestKey === undefined ? {} : { requestKey: requestKeyOf(record.requestKey) }),
    ...(version === undefined ? {} : { version }),
    ...(kind === undefined ? {} : { kind }),
    ...(itemKey === undefined ? {} : { itemKey }),
    ...(storyboardProfileKey === undefined ? {} : { storyboardProfileKey }),
    ...(videoProfileKey === undefined ? {} : { videoProfileKey }),
  }
}

export function parseCreateRenderBody(body: unknown): { requestKey: string } {
  const record = recordOf(body, ['requestKey'], ['requestKey'])
  return { requestKey: requestKeyOf(record.requestKey) }
}

export function parseEmptyBody(body: unknown): Record<string, never> {
  if (body === undefined) return {}
  recordOf(body, [])
  return {}
}

export function parseModelProfilesQuery(purpose: string | undefined): { purpose?: string } {
  if (purpose === undefined || purpose.length === 0) return {}
  if (!PURPOSE.test(purpose)) invalid()
  return { purpose }
}
