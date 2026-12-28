import {
  buildMemberParameters,
  unavailableReasonLabel,
  type ModelCapability,
  type ModelParameterField,
} from './model-settings-model.ts'
import type {
  JmTranscribeModel,
  JmTranscribePayload,
  JmTranscriptionStatus,
} from './jm-transcription-types.ts'

export type TranscriptionFormResult<T> = { ok: true; value: T } | { ok: false; message: string }

const KEYWORDS_LIMIT = 600
const KEYWORDS_COUNT_LIMIT = 60
const KEYWORD_SPLIT = /[,，;；、\n]+/u
const DEFAULT_TRANSCRIPTION_PROMPT = '大家好，今天和大家聊一聊。'
export const HINT_CODEPOINT_LIMIT = 400
const TRANSCRIPTION_MODES: readonly JmTranscribeModel[] = ['small', 'medium']
const KEYWORD_MAPPING_FIELDS = ['keywords', 'prompt', 'hints'] as const
type KeywordMappingField = (typeof KEYWORD_MAPPING_FIELDS)[number]

function hasKeywordControlCharacter(raw: string): boolean {
  for (const character of raw) {
    const code = character.codePointAt(0) ?? 0
    if (code === 0x7f) return true
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) return true
  }
  return false
}

export function keywordCounts(raw: string): { chars: number; count: number } {
  const trimmed = raw.trim()
  const terms = trimmed
    .split(KEYWORD_SPLIT)
    .map((piece) => piece.trim())
    .filter((term) => term.length > 0)
  return { chars: Array.from(trimmed).length, count: new Set(terms).size }
}

export function normalizeKeywords(raw: string): TranscriptionFormResult<string> {
  if (hasKeywordControlCharacter(raw)) return { ok: false, message: '关键词格式不合法' }
  const trimmed = raw.trim()
  if (Array.from(trimmed).length > KEYWORDS_LIMIT) {
    return { ok: false, message: '关键词最多600字，请只填写人名、地名、品牌和专业词' }
  }
  const terms: string[] = []
  for (const piece of trimmed.split(KEYWORD_SPLIT)) {
    const term = piece.trim()
    if (term.length > 0 && !terms.includes(term)) terms.push(term)
  }
  if (terms.length > KEYWORDS_COUNT_LIMIT) return { ok: false, message: '关键词最多60个' }
  return { ok: true, value: terms.join('，') }
}

export function parseTranscribeModelOption(raw: string): JmTranscribeModel | undefined {
  return raw === 'small' || raw === 'medium' ? raw : undefined
}

function modeField(fields: Record<string, ModelParameterField>): ModelParameterField | undefined {
  const field = fields.transcribeModel
  return field?.type === 'string' || field?.type === 'enum' ? field : undefined
}

export function transcriptionModes(fields: Record<string, ModelParameterField>): JmTranscribeModel[] {
  if (!modeField(fields)) return []
  return TRANSCRIPTION_MODES.filter((mode) => transcriptionModeError(fields, mode) === null)
}

export function transcriptionModeError(
  fields: Record<string, ModelParameterField>,
  mode: JmTranscribeModel,
): string | null {
  const field = modeField(fields)
  if (!field) {
    return mode === 'medium'
      ? null
      : `当前语音模型不支持识别模式 ${mode}，请改用 medium 或其他支持该模式的模型`
  }
  if (field.type === 'enum' && field.enum && !field.enum.includes(mode)) {
    return `当前语音模型不支持识别模式 ${mode}，请选择档案允许的模式`
  }
  if (field.minLength !== undefined && mode.length < field.minLength) {
    return `模型参数有误：参数 transcribeModel 长度不能少于 ${field.minLength}`
  }
  if (field.maxLength !== undefined && mode.length > field.maxLength) {
    return `模型参数有误：参数 transcribeModel 长度不能超过 ${field.maxLength}`
  }
  return null
}

export function defaultTranscriptionMode(
  fields: Record<string, ModelParameterField>,
): JmTranscribeModel | '' {
  if (!modeField(fields)) return 'medium'
  const modes = transcriptionModes(fields)
  if (modes.includes('medium')) return 'medium'
  return modes[0] ?? ''
}

export function keywordMappingTargets(fields: Record<string, ModelParameterField>): KeywordMappingField[] {
  return KEYWORD_MAPPING_FIELDS.filter((name) => fields[name]?.type === 'string')
}

export function speechEditableFields(
  fields: Record<string, ModelParameterField>,
): Record<string, ModelParameterField> {
  const result: Record<string, ModelParameterField> = {}
  for (const [name, field] of Object.entries(fields)) {
    if (name === 'transcribeModel') continue
    if (KEYWORD_MAPPING_FIELDS.includes(name as KeywordMappingField) && field.type === 'string') {
      continue
    }
    result[name] = field
  }
  return result
}

function mappedKeywordParameters(
  targets: KeywordMappingField[],
  keywords: string,
): Partial<Record<KeywordMappingField, string>> {
  const result: Partial<Record<KeywordMappingField, string>> = {}
  if (targets.includes('keywords')) result.keywords = keywords
  if (targets.includes('hints') && keywords.length > 0) {
    result.hints = `可能出现的词语：${keywords}`
  }
  if (targets.includes('prompt')) {
    result.prompt =
      keywords.length > 0
        ? `${DEFAULT_TRANSCRIPTION_PROMPT}可能出现的词语：${keywords}。`
        : DEFAULT_TRANSCRIPTION_PROMPT
  }
  return result
}

type KeywordValueResult = { ok: true; value: string | undefined } | { ok: false; message: string }

function resolveKeywordValue(
  name: KeywordMappingField,
  field: ModelParameterField,
  value: string | undefined,
): KeywordValueResult {
  if (value !== undefined) return { ok: true, value }
  if (field.required) return { ok: false, message: `模型参数有误：请填写参数 ${name}` }
  if (field.default === undefined) return { ok: true, value: undefined }
  if (typeof field.default !== 'string') {
    return { ok: false, message: `模型参数有误：参数 ${name} 的默认值不合法` }
  }
  return { ok: true, value: field.default }
}

function keywordLengthError(
  name: KeywordMappingField,
  field: ModelParameterField,
  value: string,
): string | null {
  if (field.minLength !== undefined && value.length < field.minLength) {
    return `模型参数有误：参数 ${name} 长度不能少于 ${field.minLength}`
  }
  if (field.maxLength !== undefined && value.length > field.maxLength) {
    return `模型参数有误：参数 ${name} 长度不能超过 ${field.maxLength}`
  }
  return null
}

function bailianKeywordError(keywords: unknown, weight: unknown): string | null {
  if (typeof keywords !== 'string' || !keywords) {
    return weight === undefined ? null : '填写热词后才能指定热词权重'
  }
  if (typeof weight !== 'number' || ![1, 2, 3, 4, 5, 50].includes(weight)) {
    return '百炼独立热词需要指定权重 hotwordWeight（1 至 5 或 50）'
  }
  const words = keywords.split('，')
  if (weight === 50 && words.length > 50) return '百炼超级热词最多 50 个'
  if (
    words.some((word) =>
      /\P{ASCII}/u.test(word) ? Array.from(word).length > 15 : word.split(/ +/u).length > 7,
    )
  ) {
    return '百炼热词含非 ASCII 字符时最多 15 个字符，纯 ASCII 最多 7 个片段'
  }
  return null
}

function bailianParameterError(
  fields: Record<string, ModelParameterField>,
  values: Record<string, unknown>,
): string | null {
  const weight = values.hotwordWeight ?? fields.hotwordWeight?.default
  return bailianKeywordError(values.keywords, weight) ?? bailianHintError(fields, values)
}

function bailianHintError(
  fields: Record<string, ModelParameterField>,
  values: Record<string, unknown>,
): string | null {
  let context = ''
  for (const key of ['hints', 'input_text', 'inputText', 'prompt']) {
    const text = values[key] ?? fields[key]?.default
    if (text === undefined) continue
    if (typeof text !== 'string') return `参数 ${key} 必须为文本`
    if (!text.trim()) return `参数 ${key} 不能为空白，请填写热词或切换模型`
    context += text
  }
  const count = Array.from(context).length
  return count > HINT_CODEPOINT_LIMIT
    ? `百炼转写提示合计 ${count} 码点，最多 ${HINT_CODEPOINT_LIMIT} 码点，请精简热词或提示后重试`
    : null
}

function mappedTargetError(
  profile: ModelCapability,
  name: KeywordMappingField,
  field: ModelParameterField,
  value: string,
): string | null {
  const lengthError = keywordLengthError(name, field, value)
  if (lengthError !== null) return lengthError
  if (profile.provider === 'bailian' || name === 'keywords') return null
  if (!value.trim()) return `模型参数有误：参数 ${name} 不能为空白，请填写热词或切换模型`
  const count = Array.from(value).length
  return count > HINT_CODEPOINT_LIMIT
    ? `模型参数有误：参数 ${name} 映射后为 ${count} 码点，超过单条提示最多 ${HINT_CODEPOINT_LIMIT} 码点的上限，请精简热词后重试`
    : null
}

function mappedKeywordError(
  profile: ModelCapability,
  keywords: string,
  parameters: Record<string, unknown>,
): string | null {
  const fields = profile.parameters
  const targets = keywordMappingTargets(fields)
  if (targets.length === 0 && keywords.length > 0) {
    return '当前语音模型不支持热词，请清空热词或切换支持热词的模型'
  }
  const mapped = mappedKeywordParameters(targets, keywords)
  for (const name of targets) {
    const field = fields[name]
    if (!field) continue
    const resolved = resolveKeywordValue(name, field, mapped[name])
    if (!resolved.ok) return resolved.message
    if (resolved.value === undefined) continue
    const error = mappedTargetError(profile, name, field, resolved.value)
    if (error !== null) return error
  }
  return profile.provider === 'bailian' ? bailianParameterError(fields, { ...parameters, ...mapped }) : null
}

export function buildTranscribePayload(input: {
  profile: ModelCapability | undefined
  values: Record<string, string | boolean>
  transcribeModel: string
  keywords: string
}): TranscriptionFormResult<JmTranscribePayload> {
  if (!input.profile) return { ok: false, message: '请选择语音转写模型' }
  if (!input.profile.available) {
    return { ok: false, message: unavailableReasonLabel(input.profile.unavailableReason) }
  }
  const transcribeModel = parseTranscribeModelOption(input.transcribeModel)
  if (!transcribeModel) return { ok: false, message: '文案识别模式无效' }
  const modeError = transcriptionModeError(input.profile.parameters, transcribeModel)
  if (modeError !== null) return { ok: false, message: modeError }
  const keywords = normalizeKeywords(input.keywords)
  if (!keywords.ok) return keywords
  const parameters = buildMemberParameters(speechEditableFields(input.profile.parameters), input.values)
  if (!parameters.ok) return { ok: false, message: `模型参数有误：${parameters.message}` }
  const mappedError = mappedKeywordError(input.profile, keywords.value, parameters.value)
  if (mappedError !== null) return { ok: false, message: mappedError }
  return {
    ok: true,
    value: {
      modelProfileKey: input.profile.profileKey,
      modelParameters: parameters.value,
      transcribeModel,
      keywords: keywords.value,
    },
  }
}

export function formatClockSeconds(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}

export function formatMsClock(ms: number | null): string {
  return ms === null ? '--:--' : formatClockSeconds(ms / 1000)
}

export function segmentListenWindow(
  beginMs: number | null,
  endMs: number | null,
): { startSeconds: number; stopSeconds: number } | null {
  if (beginMs === null || endMs === null) return null
  return {
    startSeconds: Math.max(0, (beginMs - 150) / 1000),
    stopSeconds: (endMs + 200) / 1000,
  }
}

export function progressStepIndex(stage: string): number {
  switch (stage) {
    case 'extracting':
      return 0
    case 'loading':
      return 1
    case 'decoding':
      return 2
    case 'saving':
      return 3
    case 'complete':
      return 4
    default:
      return -1
  }
}

export function isActiveTranscriptionStatus(status: JmTranscriptionStatus): boolean {
  return status === 'queued' || status === 'normalizing' || status === 'transcribing' || status === 'saving'
}

export function transcriptionStatusLabel(status: JmTranscriptionStatus): string {
  switch (status) {
    case 'queued':
      return '排队中'
    case 'normalizing':
      return '音轨处理中'
    case 'transcribing':
      return '文字识别中'
    case 'saving':
      return '正在保存'
    case 'succeeded':
      return '识别完成'
    case 'failed':
      return '识别失败'
    case 'cancelled':
      return '已取消'
  }
}

export function formatByteSize(byteSize: number): string {
  if (byteSize < 1024) return `${byteSize} 字节`
  if (byteSize < 1024 * 1024) return `${(byteSize / 1024).toFixed(1)} KB`
  return `${(byteSize / (1024 * 1024)).toFixed(1)} MB`
}
