import type { ModelParameterFieldView } from '../mp-005-views.ts'
import { normalizeModelParameters, type ModelParameterNormalization } from './model-params.ts'
import type { JmJsonObject, JmTranscribeModel } from './types.ts'

const DEFAULT_TRANSCRIPTION_PROMPT = '大家好，今天和大家聊一聊。'
// 百炼 collectHints 按同轮全部上下文计数，独立词表 keywords 不参与。
const HINT_CODEPOINT_LIMIT = 400

export type TranscribeOptions = {
  transcribeModel: JmTranscribeModel
  keywords: string
  provider?: string
}

type SpeechFields = Record<string, ModelParameterFieldView>

function applyMode(
  merged: JmJsonObject,
  modelField: ModelParameterFieldView | undefined,
  mode: JmTranscribeModel,
): string | null {
  if (modelField?.type !== 'string' && modelField?.type !== 'enum') {
    return mode === 'medium'
      ? null
      : `当前语音模型不支持识别模式 ${mode}，请改用 medium 或其他支持该模式的模型`
  }
  if (modelField.type === 'enum' && modelField.enum && !modelField.enum.includes(mode)) {
    return `当前语音模型不支持识别模式 ${mode}，请选择档案允许的模式`
  }
  merged.transcribeModel = mode
  return null
}

function applyKeywords(merged: JmJsonObject, fields: SpeechFields, keywords: string): string | null {
  const targets = ['keywords', 'hints', 'prompt'].filter((name) => fields[name]?.type === 'string')
  if (targets.includes('keywords')) merged.keywords = keywords
  if (targets.includes('hints')) {
    if (keywords.length > 0) merged.hints = `可能出现的词语：${keywords}`
    else delete merged.hints
  }
  if (targets.includes('prompt')) {
    merged.prompt =
      keywords.length > 0
        ? `${DEFAULT_TRANSCRIPTION_PROMPT}可能出现的词语：${keywords}。`
        : DEFAULT_TRANSCRIPTION_PROMPT
  }
  if (targets.length === 0 && keywords.length > 0) {
    return '当前语音模型不支持热词，请清空热词或切换支持热词的模型'
  }
  return null
}

function applyBailianLanguage(fields: SpeechFields, merged: JmJsonObject): void {
  const names = ['language', 'languageHints', 'language_hints'].filter((name) => fields[name])
  if (names.some((name) => Object.hasOwn(merged, name) || fields[name]?.default !== undefined)) return
  const field = names[0]
  if (field) merged[field] = 'zh'
}

function exceedsWordLimit(word: string): boolean {
  return /\P{ASCII}/u.test(word) ? Array.from(word).length > 15 : word.split(/ +/u).length > 7
}

function bailianKeywordError(parameters: JmJsonObject): string | null {
  const { keywords, hotwordWeight } = parameters
  if (typeof keywords !== 'string' || !keywords) {
    return hotwordWeight === undefined ? null : '填写热词后才能指定热词权重'
  }
  if (typeof hotwordWeight !== 'number' || ![1, 2, 3, 4, 5, 50].includes(hotwordWeight)) {
    return '百炼独立热词需要指定权重 hotwordWeight（1 至 5 或 50）'
  }
  const words = keywords.split('，')
  if (hotwordWeight === 50 && words.length > 50) return '百炼超级热词最多 50 个'
  if (words.some(exceedsWordLimit)) {
    return '百炼热词含非 ASCII 字符时最多 15 个字符，纯 ASCII 最多 7 个片段'
  }
  return null
}

export function mergeSpeechModelParameters(
  fields: SpeechFields,
  raw: JmJsonObject,
  options: TranscribeOptions,
): ModelParameterNormalization {
  const merged: JmJsonObject = { ...raw }
  if (options.provider === 'bailian') applyBailianLanguage(fields, merged)
  const error =
    applyMode(merged, fields.transcribeModel, options.transcribeModel) ??
    applyKeywords(merged, fields, options.keywords)
  if (error !== null) return { ok: false, message: error }
  const normalized = normalizeModelParameters(fields, merged)
  if (!normalized.ok) return normalized
  if (options.provider === 'bailian') {
    const message = bailianKeywordError(normalized.value)
    if (message) return { ok: false, message }
  }
  return validateSpeechHints(normalized, options.provider === 'bailian')
}

function speechHintText(
  name: string,
  value: unknown,
  bailian: boolean,
): { ok: true; value: string | undefined } | { ok: false; message: string } {
  if (value === undefined) return { ok: true, value: undefined }
  if (typeof value !== 'string') {
    return bailian ? { ok: false, message: `参数 ${name} 必须为文本` } : { ok: true, value: undefined }
  }
  if (!value.trim()) return { ok: false, message: `参数 ${name} 不能为空白，请填写热词或切换模型` }
  return { ok: true, value }
}

function collectSpeechHints(
  normalized: Extract<ModelParameterNormalization, { ok: true }>,
  bailian: boolean,
): { ok: true; value: string[] } | { ok: false; message: string } {
  const fields = bailian ? ['hints', 'input_text', 'inputText', 'prompt'] : ['hints', 'prompt']
  const hints: string[] = []
  for (const name of fields) {
    const checked = speechHintText(name, normalized.value[name], bailian)
    if (!checked.ok) return checked
    if (checked.value !== undefined) hints.push(checked.value)
  }
  return { ok: true, value: hints }
}

function speechHintLengthError(text: string, bailian: boolean): string | null {
  const count = Array.from(text).length
  if (count <= HINT_CODEPOINT_LIMIT) return null
  const label = bailian ? '百炼转写提示合计' : '单条转写提示'
  return `${label} ${count} 码点，最多 ${HINT_CODEPOINT_LIMIT} 码点，请精简热词或提示后重试`
}

function validateSpeechHints(
  normalized: Extract<ModelParameterNormalization, { ok: true }>,
  bailian: boolean,
): ModelParameterNormalization {
  const collected = collectSpeechHints(normalized, bailian)
  if (!collected.ok) return collected
  const hints = bailian ? [collected.value.join('')] : collected.value
  for (const text of hints) {
    const message = speechHintLengthError(text, bailian)
    if (message !== null) return { ok: false, message }
  }
  return normalized
}
