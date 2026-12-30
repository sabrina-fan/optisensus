import { buildMemberParameters } from '../../model-settings-model.ts'
import type { ModelCapability } from '../../model-settings-types.ts'
import { field } from './canvas-node-plan.ts'
type Meta = Record<string, unknown>
export function speech(
  text: string,
  meta: Meta,
  profile: Pick<ModelCapability, 'modelId'> & Partial<Pick<ModelCapability, 'parameters'>>,
) {
  const key = profile.modelId.toLowerCase()
  if (key === 'glm-tts' && text.length > 1024) throw new Error('GLM-TTS 文本不能超过 1024 个字符')
  if (/clone|design/u.test(key) || meta.mimoVoiceDesignPrompt)
    throw new Error('当前语音网关不支持节点克隆或音色设计')
  const preset = voicePreset(key)
  return voiceSettings(text, meta, preset, profile.parameters)
}
function voicePreset(key: string) {
  const presets = [
    { match: key === 'glm-tts', prefix: 'glmTts', voice: 'tongtong' },
    { match: key.includes('gemini'), prefix: 'geminiTts', voice: 'Kore' },
    { match: key.includes('mimo'), prefix: 'mimoTts', voice: '冰糖' },
    { match: key.includes('grok'), prefix: 'grokTts', voice: 'eve' },
    {
      match: /^(?:minimax-)?speech-(?:0[12]|2\.[68])-(?:hd|turbo)$/u.test(key),
      prefix: 'miniMaxTts',
      voice: 'female-yujie',
    },
  ]
  return presets.find((p) => p.match) ?? { prefix: 'audio', voice: 'alloy' }
}
function authorizedVoice(
  meta: Meta,
  preset: ReturnType<typeof voicePreset>,
  schema: ModelCapability['parameters'][string] | undefined,
) {
  const voice = field(meta[preset.prefix + 'Voice']) || field(schema?.default) || preset.voice
  if (schema?.type === 'enum' && !schema.enum?.includes(voice))
    throw new Error('该音色未授权，请核对节点或档案音色')
  if (!/^[A-Za-z0-9._:-]{1,128}$/u.test(voice)) throw new Error('该音色需要网关授权别名')
  return voice
}

function voiceSettings(
  text: string,
  meta: Meta,
  preset: ReturnType<typeof voicePreset>,
  fields: ModelCapability['parameters'] | undefined,
) {
  const voice = authorizedVoice(meta, preset, fields?.voice)
  const rate = Number(meta[preset.prefix + 'Speed'] ?? 1)
  if (!(rate >= 0.5 && rate <= 2)) throw new Error('语速超出网关范围')
  const parameters = speechOptions(meta, preset.prefix, fields)
  return { synthesis: { text, voice, rate }, parameters }
}

function validateAudioOption(
  label: string,
  value: string,
  schema: ModelCapability['parameters'][string] | undefined,
) {
  if (!schema || !['enum', 'string'].includes(schema.type)) throw new Error('当前档案不支持' + label)
  const result = buildMemberParameters({ [label]: schema }, { [label]: value })
  if (!result.ok) throw new Error(result.message)
}
function speechOptions(meta: Meta, prefix: string, fields: ModelCapability['parameters'] | undefined) {
  const parameters: Meta = {}
  for (const option of audioOptions(prefix)) {
    const value = field(meta[option.key]).trim()
    const schema = fields?.[option.name]
    if (!value && !schema?.required) continue
    if (fields) {
      validateAudioOption(option.label, value, schema)
    }
    if (value) parameters[option.name] = value
  }
  return parameters
}

function audioOptions(prefix: string) {
  const options = [{ key: prefix + 'Format', name: 'response_format', label: '格式' }]
  if (['audio', 'mimoTts'].includes(prefix))
    options.push({ key: 'audioInstructions', name: 'instructions', label: '指令' })
  if (prefix === 'grokTts') options.push({ key: 'grokTtsLanguage', name: 'language', label: '语言' })
  return options
}

export function audioFields(profile: ModelCapability) {
  const preset = voicePreset(profile.modelId.toLowerCase())
  return { ...preset, options: audioOptions(preset.prefix) }
}
