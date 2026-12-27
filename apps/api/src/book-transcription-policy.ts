import type { ModelCapabilityView } from './mp-005-views.js'
import { validateSelectionParameters } from './model-selection.js'

export type BookTranscriptionMode = 'auto' | 'guided'

export type BookTranscriptionPolicy = {
  readonly mode: BookTranscriptionMode
  readonly title: string
}

export type BookTranscriptionParameters = {
  readonly parameters: Record<string, unknown>
  readonly vocabulary: string | null
}

const VOCABULARY_CODEPOINT_LIMIT = 150
const AUTO_VOCABULARY_SUFFIX = '，翻书，第几页，图文，目录，实操步骤。'
const PET_VOCABULARY_SUFFIX =
  '宠物短视频带货，商品橱窗，小黄车，猫粮，狗粮，养宠物，使用场景，选品，手把手，AI，DeepSeek，豆包，即梦，剪映，佣金，猫抓板，胸背带，尺码表，除味喷雾，一件代发。'
const VOCABULARY_FIELDS = ['initial_prompt', 'prompt'] as const

function autoVocabulary(title: string): string {
  const full = `${title}${AUTO_VOCABULARY_SUFFIX}${title.includes('宠物') ? PET_VOCABULARY_SUFFIX : ''}`
  return Array.from(full).slice(0, VOCABULARY_CODEPOINT_LIMIT).join('')
}

export function bookTranscriptionVocabulary(mode: BookTranscriptionMode, title: string): string | null {
  switch (mode) {
    case 'auto':
      return autoVocabulary(title)
    case 'guided':
      return null
    default: {
      const unsupported: never = mode
      throw new RangeError(`Unsupported book transcription mode: ${String(unsupported)}`)
    }
  }
}

function firstDeclared(fields: Record<string, unknown>, names: readonly string[]): string | undefined {
  return names.find((name) => Object.hasOwn(fields, name))
}

function baseParameters(
  fields: Record<string, unknown>,
  mode: BookTranscriptionMode,
): Record<string, unknown> {
  return {
    ...(fields.language ? { language: 'zh' } : {}),
    ...(fields.punctuation ? { punctuation: true } : {}),
    ...(Object.hasOwn(fields, 'beam_size') ? { beam_size: mode === 'auto' ? 4 : 5 } : {}),
    ...(Object.hasOwn(fields, 'vad_filter') ? { vad_filter: true } : {}),
    ...(Object.hasOwn(fields, 'word_timestamps') ? { word_timestamps: true } : {}),
  }
}

function vocabularyParameters(
  fields: Record<string, unknown>,
  vocabulary: string | null,
): Record<string, unknown> {
  if (vocabulary === null) return {}
  const promptField = firstDeclared(fields, VOCABULARY_FIELDS)
  return {
    ...(promptField === undefined ? {} : { [promptField]: vocabulary }),
    ...(Object.hasOwn(fields, 'condition_on_previous_text') ? { condition_on_previous_text: false } : {}),
  }
}

export function bookTranscriptionParameters(
  profile: ModelCapabilityView,
  defaults: Record<string, unknown>,
  policy: BookTranscriptionPolicy,
): BookTranscriptionParameters | undefined {
  const fields = profile.parameters
  const vocabulary = bookTranscriptionVocabulary(policy.mode, policy.title)
  const parameters = {
    ...baseParameters(fields, policy.mode),
    ...vocabularyParameters(fields, vocabulary),
  }
  const normalized = validateSelectionParameters(profile, { ...parameters, ...defaults })
  return normalized === undefined ? undefined : { parameters: normalized, vocabulary }
}
