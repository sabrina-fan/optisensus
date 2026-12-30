import { accessFail } from './access-policy.js'
import type { ModelCapabilityView } from './mp-005-views.js'
import type { ModelInvocationInput } from './mp-005-contract.js'
import type { TextOrder } from './budgeted-call-types.js'

const textPurposes = new Set([
  'text.generate',
  'script.storyboard',
  'book.free',
  'book.ideas',
  'book.layout',
  'style.propose',
  'recipe.patch',
])
export function managedText(purpose: string) {
  return !!process.env.OPTISENSUS_TEXT_MODEL_ID && textPurposes.has(purpose)
}

export function allowedText(profile: ModelCapabilityView) {
  return (
    managedText(profile.purpose) &&
    profile.modelId === process.env.OPTISENSUS_TEXT_MODEL_ID &&
    profile.provider === 'bailian' &&
    profile.capabilities.includes('text.generate') &&
    !profile.generation &&
    profile.capabilities.every(
      (capability) => capability === 'text.generate' || capability === 'vision.analyze',
    )
  )
}

export function visibleModel(profile: ModelCapabilityView) {
  if (!process.env.OPTISENSUS_TEXT_MODEL_ID) return true
  if (!textPurposes.has(profile.purpose) && !profile.capabilities.includes('text.generate')) return true
  return allowedText(profile)
}

const chatFields = new Set([
  'prompt',
  'messages',
  'historyRange',
  'toolHistory',
  'stream',
  'tools',
  'responseFormat',
])

function requireTextInput(input: ModelInvocationInput['input']) {
  const prompt = typeof input.prompt === 'string'
  const dialogue = Array.isArray(input.messages)
  if (prompt === dialogue || Object.keys(input).some((key) => !chatFields.has(key))) {
    accessFail('INVALID_INPUT', '文本模型仅接受提示词或对话消息', 400, 'text_input_required')
  }
}

export function pinnedTextRequest(order: TextOrder, request: ModelInvocationInput) {
  requireTextInput(request.input)
  const { model, configVersion, purpose, profileKey } = order
  const expected = request.expectedModel
  if (
    purpose !== request.purpose ||
    profileKey !== request.profileKey ||
    request.expectedPriceVersion !== undefined ||
    (expected && (expected.modelId !== model || expected.configVersion !== configVersion))
  ) {
    accessFail('MODEL_CONFIG_CHANGED', '文本模型档案已变化，请刷新后再提交', 409, 'text_profile_changed')
  }
  return { ...request, expectedModel: { modelId: model, configVersion } }
}
