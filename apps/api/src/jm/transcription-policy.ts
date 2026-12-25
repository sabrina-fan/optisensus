import { MP005_PATTERNS } from '../mp-005-contract-base.ts'
import type { ModelParameterFieldView, ModelCapabilityView } from '../mp-005-views.ts'
import { JmError } from './errors.ts'
import { normalizeModelParameters } from './model-params.ts'
import { checkAllowed, failure, recordOf, type JmParsed } from './values.ts'
import { parseModelParametersValue } from './task-policy.ts'
import { parseUploadCompleteBody } from './policy.ts'
import { JM_MAX_BYTES, hasControlCharacter, validContentType, normalizedContentType } from './policy.ts'
import type {
  JmJsonObject,
  JmTranscribeModel,
  JmTranscriptionProgressRecord,
  JmTranscriptionBackupRecord,
} from './types.ts'
import type { SpeechTranscriptionView } from '../mp-006-views.ts'

export const TRANSCRIPTION_PROGRESS_QUEUED = '正在准备文案识别'
export const TRANSCRIPTION_PROGRESS_EXTRACTING = '正在提取视频音轨'
export const TRANSCRIPTION_PROGRESS_DECODING = '正在分析人声并识别文字，等待本轮结果'
export const TRANSCRIPTION_PROGRESS_SAVING = '文字识别完成，正在备份文案、整理校对信息并保存'
export const TRANSCRIPTION_PROGRESS_COMPLETE = 'complete'

const KEYWORDS_LIMIT = 600
const KEYWORDS_COUNT_LIMIT = 60
const VIDEO_EXTENSIONS = ['mp4', 'mov', 'webm', 'mkv'] as const
const ACTIVE_STATUSES = new Set(['queued', 'normalizing', 'transcribing', 'saving'])

export function isActiveTranscription(status: string): boolean {
  return ACTIVE_STATUSES.has(status)
}

export type TranscribeOptions = {
  transcribeModel: JmTranscribeModel
  keywords: string
}

function parseTranscribeModel(raw: unknown): JmParsed<JmTranscribeModel> {
  if (raw === undefined) return { ok: true, value: 'medium' }
  if (raw === 'small' || raw === 'medium') return { ok: true, value: raw }
  return failure(false, 'JM_TRANSCRIPTION_OPTIONS_INVALID', '文案识别模式无效')
}

function hasKeywordControlCharacter(raw: string): boolean {
  for (const character of raw) {
    const code = character.codePointAt(0) ?? 0
    if (code === 0x7f) return true
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) return true
  }
  return false
}

function normalizeKeywords(raw: string): JmParsed<string> {
  if (hasKeywordControlCharacter(raw)) {
    return failure(false, 'JM_TRANSCRIPTION_OPTIONS_INVALID', '关键词格式不合法')
  }
  const trimmed = raw.trim()
  if (trimmed.length > KEYWORDS_LIMIT) {
    return failure(
      false,
      'JM_TRANSCRIPTION_OPTIONS_INVALID',
      '关键词最多600字，请只填写人名、地名、品牌和专业词',
    )
  }
  const terms: string[] = []
  for (const piece of trimmed.split(/[,，;；、\n]+/u)) {
    const term = piece.trim()
    if (term.length > 0 && !terms.includes(term)) terms.push(term)
  }
  if (terms.length > KEYWORDS_COUNT_LIMIT) {
    return failure(false, 'JM_TRANSCRIPTION_OPTIONS_INVALID', '关键词最多60个')
  }
  return { ok: true, value: terms.join('，') }
}

function parseKeywords(raw: unknown): JmParsed<string> {
  if (raw === undefined) return { ok: true, value: '' }
  if (typeof raw !== 'string') {
    return failure(false, 'JM_TRANSCRIPTION_OPTIONS_INVALID', '关键词格式不合法')
  }
  return normalizeKeywords(raw)
}

export function parseTranscribeOptions(raw: {
  transcribeModel?: unknown
  keywords?: unknown
}): TranscribeOptions {
  const model = parseTranscribeModel(raw.transcribeModel)
  if (!model.ok) throwJmParsed(model)
  const keywords = parseKeywords(raw.keywords)
  if (!keywords.ok) throwJmParsed(keywords)
  return {
    transcribeModel: (model as { ok: true; value: JmTranscribeModel }).value,
    keywords: (keywords as { ok: true; value: string }).value,
  }
}

function throwJmParsed(parsed: { ok: false; code?: string; message?: string; tampered: boolean }): never {
  throw new JmError(
    (parsed.code ?? 'INVALID_JM_INPUT') as JmError['code'],
    parsed.message ?? '请求参数不合法',
    parsed.tampered ? 'identity_tampering' : 'invalid_jm_input',
  )
}

export type TranscribeInput = TranscribeOptions & {
  modelProfileKey: string
  modelParameters: JmJsonObject
}

export function parseTranscribeBody(body: unknown): JmParsed<TranscribeInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['modelProfileKey', 'modelParameters', 'transcribeModel', 'keywords'])
  if (!shape.ok) return failure(shape.tampered)
  if (typeof record.modelProfileKey !== 'string' || !MP005_PATTERNS.profileKey.test(record.modelProfileKey)) {
    return failure(false, 'JM_MODEL_REQUIRED', '请选择语音转写模型')
  }
  const rawParameters = record.modelParameters === undefined ? {} : record.modelParameters
  const parameters = parseModelParametersValue(rawParameters)
  if (!parameters) {
    return failure(false, 'JM_MODEL_PARAMETERS_INVALID', '模型参数必须是符合限制的 JSON 对象')
  }
  const model = parseTranscribeModel(record.transcribeModel)
  if (!model.ok) return model
  const keywords = parseKeywords(record.keywords)
  if (!keywords.ok) return keywords
  return {
    ok: true,
    value: {
      modelProfileKey: record.modelProfileKey,
      modelParameters: parameters,
      transcribeModel: model.value,
      keywords: keywords.value,
    },
  }
}

export function mergeSpeechModelParameters(
  fields: Record<string, ModelParameterFieldView>,
  raw: JmJsonObject,
  options: TranscribeOptions,
): { ok: true; value: JmJsonObject } | { ok: false; message: string } {
  const merged: JmJsonObject = { ...raw }
  const modelField = fields.transcribeModel
  if (modelField && (modelField.type === 'string' || modelField.type === 'enum')) {
    merged.transcribeModel = options.transcribeModel
  }
  const keywordField = fields.keywords
  if (keywordField && keywordField.type === 'string') {
    merged.keywords = options.keywords
  }
  return normalizeModelParameters(fields, merged)
}

export function modelAvailabilityError(profile: ModelCapabilityView): JmError | null {
  if (
    profile.authorization.state === 'revoked' ||
    profile.unavailableReason === 'MODEL_AUTHORIZATION_REVOKED'
  ) {
    return new JmError('JM_AUTHORIZATION_REVOKED', '模型授权已撤销')
  }
  if (!profile.authorization.authorized || profile.unavailableReason === 'MODEL_AUTHORIZATION_EXPIRED') {
    return new JmError('JM_AUTHORIZATION_EXPIRED', '模型授权已过期')
  }
  if (profile.unavailableReason === 'MODEL_PROFILE_DISABLED') {
    return new JmError('JM_MODEL_DISABLED', '模型已停用')
  }
  if (!profile.available) return new JmError('JM_MODEL_UNAVAILABLE', '模型当前不可用')
  return null
}

export type BenchmarkUploadInput = {
  fileName: string
  contentType: string
  byteSize: number
}

function benchmarkFileName(raw: unknown): string | null {
  if (
    typeof raw !== 'string' ||
    raw.length === 0 ||
    raw.length > 255 ||
    hasControlCharacter(raw) ||
    /[\\/]/u.test(raw) ||
    raw.trim().length === 0
  ) {
    return null
  }
  const dot = raw.lastIndexOf('.')
  if (dot <= 0 || dot === raw.length - 1) return null
  const extension = raw.slice(dot + 1).toLowerCase()
  return (VIDEO_EXTENSIONS as readonly string[]).includes(extension) ? raw : null
}

function parseBenchmarkByteSize(raw: unknown): JmParsed<number> {
  if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw <= 0) return failure()
  if (raw > JM_MAX_BYTES) {
    return failure(false, 'JM_UPLOAD_TOO_LARGE', '对标视频不能超过 2GB')
  }
  return { ok: true, value: raw }
}

function isBenchmarkContentType(contentType: string): boolean {
  return contentType.startsWith('video/') || contentType === 'application/octet-stream'
}

export function parseBenchmarkUploadBody(body: unknown): JmParsed<BenchmarkUploadInput> {
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['fileName', 'contentType', 'byteSize'])
  if (!shape.ok) return failure(shape.tampered)
  const fileName = benchmarkFileName(record.fileName)
  if (fileName === null) {
    return failure(false, 'JM_UPLOAD_FORMAT_UNSUPPORTED', '对标视频格式不受支持')
  }
  if (!validContentType(record.contentType)) return failure()
  const contentType = normalizedContentType(record.contentType)
  if (!isBenchmarkContentType(contentType)) {
    return failure(false, 'JM_UPLOAD_FORMAT_UNSUPPORTED', '对标视频格式不受支持')
  }
  const byteSize = parseBenchmarkByteSize(record.byteSize)
  if (!byteSize.ok) return byteSize
  return { ok: true, value: { fileName, contentType, byteSize: byteSize.value } }
}

export function parseBenchmarkCompleteBody(body: unknown): JmParsed<string> {
  return parseUploadCompleteBody(body)
}

export type PunctuationPreviewRequest = { script: string | null }

export function parsePunctuationPreviewBody(body: unknown): JmParsed<PunctuationPreviewRequest> {
  if (body === undefined) return { ok: true, value: { script: null } }
  const record = recordOf(body)
  if (!record) return failure()
  const shape = checkAllowed(record, ['script'])
  if (!shape.ok) return failure(shape.tampered)
  if (record.script === undefined || record.script === null) return { ok: true, value: { script: null } }
  if (typeof record.script !== 'string') {
    return failure(false, 'JM_SCRIPT_INVALID', '请先填写文案，最多50000字')
  }
  return { ok: true, value: { script: record.script } }
}

export function validatePreviewScript(script: string): string {
  if (script.trim().length === 0 || script.length > 50_000) {
    throw new JmError('JM_SCRIPT_INVALID', '请先填写文案，最多50000字', 'invalid_jm_input')
  }
  return script
}

export function initialProgress(now: Date): JmTranscriptionProgressRecord {
  const at = now.toISOString()
  return {
    stage: 'queued',
    message: TRANSCRIPTION_PROGRESS_QUEUED,
    startedAt: at,
    stageStartedAt: at,
    advancedAt: at,
    updatedAt: at,
    processedSeconds: 0,
    totalSeconds: null,
    percent: null,
  }
}

function stageMessage(stage: JmTranscriptionProgressRecord['stage']): string {
  switch (stage) {
    case 'queued':
      return TRANSCRIPTION_PROGRESS_QUEUED
    case 'extracting':
      return TRANSCRIPTION_PROGRESS_EXTRACTING
    case 'loading':
      return '正在加载音频'
    case 'decoding':
      return TRANSCRIPTION_PROGRESS_DECODING
    case 'saving':
      return TRANSCRIPTION_PROGRESS_SAVING
    case 'complete':
      return TRANSCRIPTION_PROGRESS_COMPLETE
    case 'failed':
      return '提取失败'
  }
}

export function advanceProgress(
  previous: JmTranscriptionProgressRecord | null,
  input: {
    stage: JmTranscriptionProgressRecord['stage']
    now: Date
    message?: string
    totalSeconds?: number | null
    processedSeconds?: number
    percent?: number | null
  },
): JmTranscriptionProgressRecord {
  const at = input.now.toISOString()
  const base = previous ?? initialProgress(input.now)
  const changedStage = base.stage !== input.stage
  const message = input.message ?? stageMessage(input.stage)
  const totalSeconds = input.totalSeconds === undefined ? base.totalSeconds : input.totalSeconds
  const processedSeconds = input.processedSeconds ?? base.processedSeconds
  const percent = input.percent === undefined ? base.percent : input.percent
  return {
    stage: input.stage,
    message,
    startedAt: base.startedAt,
    stageStartedAt: changedStage ? at : base.stageStartedAt,
    advancedAt: changedStage ? at : base.advancedAt,
    updatedAt: at,
    processedSeconds,
    totalSeconds,
    percent,
  }
}

export function totalSecondsOf(view: SpeechTranscriptionView): number | null {
  const audio = view.normalizedAudio
  if (!audio || audio.timeBaseDenominator <= 0 || audio.timeBaseNumerator <= 0) return null
  const seconds = (audio.durationPts * audio.timeBaseNumerator) / audio.timeBaseDenominator
  if (!Number.isFinite(seconds) || seconds <= 0) return null
  return Number(seconds.toFixed(3))
}

export function remoteFailureMessage(code: string | undefined): string {
  switch (code) {
    case 'AUDIO_DECODE_FAILED':
      return '音频解码失败'
    case 'SPEECH_NOT_CONFIGURED':
      return '语音转写服务未配置'
    case 'MODEL_UNAVAILABLE':
      return '语音模型暂时不可用'
    default:
      return code && code.length > 0 ? `模型服务处理失败（${code}）` : '模型服务处理失败'
  }
}

export function progressForRemote(
  view: SpeechTranscriptionView,
  now: Date,
  previous: JmTranscriptionProgressRecord | null,
): JmTranscriptionProgressRecord {
  const totalSeconds = totalSecondsOf(view)
  if (view.status === 'failed') {
    const message = `提取失败：${remoteFailureMessage(view.error?.code)}`
    return advanceProgress(previous, { stage: 'failed', message, now, totalSeconds })
  }
  if (view.status === 'cancelled') {
    return advanceProgress(previous, { stage: 'failed', message: '已取消转写', now, totalSeconds })
  }
  if (view.status === 'normalizing') {
    return advanceProgress(previous, { stage: 'extracting', now, totalSeconds })
  }
  if (view.status === 'transcribing') {
    return advanceProgress(previous, { stage: 'decoding', now, totalSeconds })
  }
  return advanceProgress(previous, { stage: 'saving', now, totalSeconds })
}

export function completeProgress(
  previous: JmTranscriptionProgressRecord | null,
  now: Date,
  totalSeconds: number | null,
): JmTranscriptionProgressRecord {
  return advanceProgress(previous, {
    stage: 'complete',
    now,
    totalSeconds,
    processedSeconds: totalSeconds ?? previous?.processedSeconds ?? 0,
    percent: 100,
  })
}

export function backupStamp(now: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0')
  return [
    now.getUTCFullYear(),
    pad(now.getUTCMonth() + 1),
    pad(now.getUTCDate()),
    '-',
    pad(now.getUTCHours()),
    pad(now.getUTCMinutes()),
    pad(now.getUTCSeconds()),
  ].join('')
}

export function backupFileName(now: Date, hex: string): string {
  return `重新识别前文案_${backupStamp(now)}_${hex}.txt`
}

export function appendScriptBackup(
  backups: readonly JmTranscriptionBackupRecord[],
  script: string,
  now: Date,
  hex: string,
): JmTranscriptionBackupRecord[] {
  const existing = backups.map((entry) => ({ ...entry }))
  if (script.trim().length === 0) return existing
  existing.push({ fileName: backupFileName(now, hex), text: script, createdAt: now.toISOString() })
  return existing
}
