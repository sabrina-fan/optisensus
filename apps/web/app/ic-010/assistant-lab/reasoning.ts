import type { ModelCapability, ModelParameterField } from '../../../lib/model-settings-types.ts'

export type Reasoning = 'profile' | 'on' | 'off'
type Profile = Pick<ModelCapability, 'modelId' | 'parameters'>

// 只发送档案声明的标量。供应商的嵌套协议由对应适配器处理。
const switches = new Map<string, readonly [unknown, unknown]>([
  ['reasoning_effort', ['high', 'none']],
  ['reasoningEffort', ['high', 'none']],
  ['thinkingLevel', ['high', 'none']],
  ['thinkingBudget', [-1, 0]],
  ['thinking', ['enabled', 'disabled']],
  ['enable_thinking', [true, false]],
])

function invalid(name: string): never {
  throw new Error('请在模型档案补齐或修正参数 ' + name)
}

function checked(name: string, field: ModelParameterField, value: unknown) {
  if (field.type === 'enum') {
    if (typeof value !== 'string' || !field.enum?.includes(value)) invalid(name)
  } else if (field.type === 'boolean') {
    if (typeof value !== 'boolean') invalid(name)
  } else if (field.type === 'string') checkText(name, field, value)
  else checkNumber(name, field, value)
  return value
}
function checkText(name: string, field: ModelParameterField, value: unknown) {
  if (
    typeof value !== 'string' ||
    value.length < (field.minLength ?? 0) ||
    value.length > (field.maxLength ?? Infinity)
  )
    invalid(name)
}
function checkNumber(name: string, field: ModelParameterField, value: unknown) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    (field.type === 'integer' && !Number.isSafeInteger(value)) ||
    value < (field.min ?? -Infinity) ||
    value > (field.max ?? Infinity)
  )
    invalid(name)
}

function mapReasoning(profile: Profile, mode: Reasoning) {
  if (mode === 'profile') return
  const names = Object.keys(profile.parameters).filter((name) => switches.has(name))
  if (names.length !== 1) invalid('推理开关（需唯一已发布字段）')
  const name = names[0]!
  return reasoningValue(name, profile.parameters[name]!, profile.modelId, mode)
}
function reasoningValue(name: string, field: ModelParameterField, modelId: string, mode: Reasoning) {
  const enabled = mode === 'on'
  if (enabled && name === 'thinkingBudget' && !/gemini[-_. ]2\.5(?:\D|$)/iu.test(modelId)) invalid(name)
  const value = field.type === 'boolean' ? enabled : switches.get(name)![enabled ? 0 : 1]
  if (value === 'none' && omitOff(field)) return { name, value: undefined }
  return { name, value }
}

function omitOff(field: ModelParameterField) {
  return !field.required && field.default === undefined && !field.enum?.includes('none')
}
function parameterDefault(name: string, field: ModelParameterField, message: string) {
  if (field.default !== undefined || !field.required || field.type !== 'string' || name !== 'prompt')
    return field.default
  const limit = Math.min(field.maxLength ?? 4000, 4000)
  return message
    .trim()
    .slice(0, limit)
    .replace(/[\uD800-\uDBFF]$/u, '')
}
function validateLimit(name: string, field: ModelParameterField, value: unknown) {
  if (name === 'max_tokens' && (field.type !== 'integer' || typeof value !== 'number' || value < 1))
    invalid(name)
}
export function buildModelParameters(profile: Profile, message: string, mode: Reasoning = 'profile') {
  const reasoning = mapReasoning(profile, mode)
  const entries: [string, unknown][] = []
  for (const [name, field] of Object.entries(profile.parameters)) {
    const value = reasoning?.name === name ? reasoning.value : parameterDefault(name, field, message)
    if (value === undefined) {
      if (field.required) invalid(name)
      continue
    }
    validateLimit(name, field, value)
    entries.push([name, checked(name, field, value)])
  }
  return Object.fromEntries(entries)
}

export function turnPayload(
  profile: ModelCapability,
  grantId: string,
  question: string,
  selectedNodeIds: string[],
  { previousTurnKey, reasoning }: { previousTurnKey: string | undefined; reasoning: Reasoning },
) {
  let parameters: Record<string, unknown>
  try {
    parameters = buildModelParameters(profile, question, reasoning)
  } catch (error) {
    return error instanceof Error ? error : new Error('模型参数不合法')
  }
  return {
    purpose: 'text.generate' as const,
    profileKey: profile.profileKey,
    expectedModel: { modelId: profile.modelId, configVersion: profile.configVersion },
    parameters,
    messages: [{ role: 'user' as const, content: question }],
    ...(grantId ? { grantId } : {}),
    ...(previousTurnKey ? { previousTurnKey } : {}),
    selectedNodeIds,
  }
}
