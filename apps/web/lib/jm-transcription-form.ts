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
  return { chars: trimmed.length, count: new Set(terms).size }
}

export function normalizeKeywords(raw: string): TranscriptionFormResult<string> {
  if (hasKeywordControlCharacter(raw)) return { ok: false, message: '关键词格式不合法' }
  const trimmed = raw.trim()
  if (trimmed.length > KEYWORDS_LIMIT) {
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

export function speechEditableFields(
  fields: Record<string, ModelParameterField>,
): Record<string, ModelParameterField> {
  const result: Record<string, ModelParameterField> = {}
  for (const [name, field] of Object.entries(fields)) {
    if (name === 'transcribeModel' || name === 'keywords') continue
    result[name] = field
  }
  return result
}

function profileError(profile: ModelCapability | undefined): string | null {
  if (!profile) return '请选择语音转写模型'
  if (profile.available) return null
  return unavailableReasonLabel(profile.unavailableReason)
}

export function buildTranscribePayload(input: {
  profile: ModelCapability | undefined
  values: Record<string, string | boolean>
  transcribeModel: string
  keywords: string
}): TranscriptionFormResult<JmTranscribePayload> {
  const error = profileError(input.profile)
  if (error !== null || !input.profile) return { ok: false, message: error ?? '请选择语音转写模型' }
  const transcribeModel = parseTranscribeModelOption(input.transcribeModel)
  if (!transcribeModel) return { ok: false, message: '文案识别模式无效' }
  const keywords = normalizeKeywords(input.keywords)
  if (!keywords.ok) return keywords
  const parameters = buildMemberParameters(speechEditableFields(input.profile.parameters), input.values)
  if (!parameters.ok) return { ok: false, message: `模型参数有误：${parameters.message}` }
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
