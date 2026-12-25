import type { JsonRecord } from './identity-client.ts'
import {
  type ConfigFormValues,
  type ModelAuthorization,
  type ModelConfig,
  type ModelConfigInput,
  type ModelFormResult,
  type ModelParameterField,
  type ModelRateLimit,
} from './model-settings-types.ts'

export * from './model-settings-types.ts'
export { parseAdminProfile, parseModelConfig, parseModelInvocation } from './model-settings-parse.ts'
export {
  parseCapabilitiesEnvelope,
  parseCredentialsEnvelope,
  parseErrorEnvelope,
  parseInvocationEnvelope,
  parseInvocationSubmitEnvelope,
  parseProfileEnvelope,
  parseProfilesEnvelope,
  parsePublishEnvelope,
  parseSelectionEnvelope,
  parseSelectionsEnvelope,
  parseVersionsEnvelope,
} from './model-settings-envelopes.ts'

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function formatConfigForm(config: ModelConfig): ConfigFormValues {
  return {
    provider: config.provider,
    modelId: config.modelId,
    credentialAlias: config.credentialAlias,
    capabilities: config.capabilities.join(', '),
    rateLimitMax: config.rateLimit === null ? '' : String(config.rateLimit.maxRequests),
    rateLimitWindow: config.rateLimit === null ? '' : String(config.rateLimit.windowMs),
    providerOptions: JSON.stringify(config.providerOptions, null, 2),
    parameters: JSON.stringify(config.parameters, null, 2),
  }
}

export function emptyConfigForm(): ConfigFormValues {
  return {
    provider: '',
    modelId: '',
    credentialAlias: '',
    capabilities: '',
    rateLimitMax: '',
    rateLimitWindow: '',
    providerOptions: '{}',
    parameters: '{\n  "prompt": { "type": "string", "required": true, "minLength": 1, "maxLength": 200 }\n}',
  }
}

function parseJsonObject(text: string, label: string): ModelFormResult<Record<string, unknown>> {
  const trimmed = text.trim()
  if (trimmed.length === 0) return { ok: false, message: `${label}不能为空` }
  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (!isRecord(parsed)) return { ok: false, message: `${label}必须是 JSON 对象` }
    return { ok: true, value: parsed }
  } catch {
    return { ok: false, message: `${label}不是合法 JSON` }
  }
}

function parseCapabilityList(text: string): ModelFormResult<string[]> {
  const items = text
    .split(/[,，\n]/u)
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
  if (items.length === 0) return { ok: false, message: '至少填写一项模型能力' }
  if (new Set(items).size !== items.length) return { ok: false, message: '模型能力不能重复' }
  return { ok: true, value: items }
}

function parseRateLimitForm(maxText: string, windowText: string): ModelFormResult<ModelRateLimit | null> {
  const maxTrimmed = maxText.trim()
  const windowTrimmed = windowText.trim()
  if (maxTrimmed.length === 0 && windowTrimmed.length === 0) return { ok: true, value: null }
  if (maxTrimmed.length === 0 || windowTrimmed.length === 0) {
    return { ok: false, message: '限流需同时填写请求上限与窗口毫秒数' }
  }
  const maxRequests = Number(maxTrimmed)
  const windowMs = Number(windowTrimmed)
  if (!Number.isSafeInteger(maxRequests) || maxRequests < 1) {
    return { ok: false, message: '限流请求上限必须为正整数' }
  }
  if (!Number.isSafeInteger(windowMs) || windowMs < 1000) {
    return { ok: false, message: '限流窗口必须为不小于 1000 的整数' }
  }
  return { ok: true, value: { maxRequests, windowMs } }
}

export function configFromForm(values: ConfigFormValues): ModelFormResult<ModelConfigInput> {
  const provider = values.provider.trim()
  const modelId = values.modelId.trim()
  const credentialAlias = values.credentialAlias.trim()
  if (!provider) return { ok: false, message: '请填写供应商' }
  if (!modelId) return { ok: false, message: '请填写模型 ID' }
  if (!credentialAlias) return { ok: false, message: '请填写凭据别名' }
  const capabilities = parseCapabilityList(values.capabilities)
  if (!capabilities.ok) return capabilities
  const rateLimit = parseRateLimitForm(values.rateLimitMax, values.rateLimitWindow)
  if (!rateLimit.ok) return rateLimit
  const providerOptions = parseJsonObject(values.providerOptions, '供应商选项')
  if (!providerOptions.ok) return providerOptions
  const parameters = parseJsonObject(values.parameters, '参数定义')
  if (!parameters.ok) return parameters
  return {
    ok: true,
    value: {
      provider,
      modelId,
      credentialAlias,
      capabilities: capabilities.value,
      parameters: parameters.value,
      rateLimit: rateLimit.value,
      providerOptions: providerOptions.value,
    },
  }
}

export function initialMemberValues(
  fields: Record<string, ModelParameterField>,
): Record<string, string | boolean> {
  const values: Record<string, string | boolean> = {}
  for (const [name, field] of Object.entries(fields)) {
    const fallback = field.default
    if (typeof fallback === 'boolean') {
      values[name] = fallback
    } else if (typeof fallback === 'string' || typeof fallback === 'number') {
      values[name] = String(fallback)
    } else {
      values[name] = field.type === 'boolean' ? false : ''
    }
  }
  return values
}

function memberNumber(name: string, raw: string, field: ModelParameterField): ModelFormResult<number> {
  const trimmed = raw.trim()
  if (trimmed.length === 0) {
    if (field.required) return { ok: false, message: `请填写参数 ${name}` }
    return { ok: false, message: '' }
  }
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed)) return { ok: false, message: `参数 ${name} 必须为数字` }
  if (field.type === 'integer' && !Number.isSafeInteger(parsed)) {
    return { ok: false, message: `参数 ${name} 必须为整数` }
  }
  if (field.min !== undefined && parsed < field.min) {
    return { ok: false, message: `参数 ${name} 不能小于 ${field.min}` }
  }
  if (field.max !== undefined && parsed > field.max) {
    return { ok: false, message: `参数 ${name} 不能大于 ${field.max}` }
  }
  return { ok: true, value: parsed }
}

function emptyTextValue(name: string, field: ModelParameterField): ModelFormResult<unknown> {
  if (field.required) return { ok: false, message: `请填写参数 ${name}` }
  return { ok: true, value: undefined }
}

function textConstraintError(name: string, field: ModelParameterField, raw: string): string | null {
  if (field.type === 'enum' && field.enum && !field.enum.includes(raw)) {
    return `参数 ${name} 不在允许的选项内`
  }
  if (field.minLength !== undefined && raw.length < field.minLength) {
    return `参数 ${name} 长度不能少于 ${field.minLength}`
  }
  if (field.maxLength !== undefined && raw.length > field.maxLength) {
    return `参数 ${name} 长度不能超过 ${field.maxLength}`
  }
  return null
}

function memberTextValue(name: string, field: ModelParameterField, raw: string): ModelFormResult<unknown> {
  if (raw.length === 0) return emptyTextValue(name, field)
  const error = textConstraintError(name, field, raw)
  return error === null ? { ok: true, value: raw } : { ok: false, message: error }
}

function memberValue(
  name: string,
  field: ModelParameterField,
  value: string | boolean,
): ModelFormResult<unknown> {
  if (field.type === 'boolean') {
    return { ok: true, value: value === true || value === 'true' }
  }
  if (typeof value === 'boolean') return { ok: false, message: `参数 ${name} 必须为文本` }
  if (field.type === 'number' || field.type === 'integer') {
    const parsed = memberNumber(name, value, field)
    if (!parsed.ok && parsed.message === '') return { ok: true, value: undefined }
    return parsed
  }
  return memberTextValue(name, field, value.trim())
}

export function buildMemberParameters(
  fields: Record<string, ModelParameterField>,
  values: Record<string, string | boolean>,
): ModelFormResult<Record<string, unknown>> {
  const parameters: Record<string, unknown> = {}
  for (const [name, field] of Object.entries(fields)) {
    const raw = values[name] ?? (field.type === 'boolean' ? false : '')
    const parsed = memberValue(name, field, raw)
    if (!parsed.ok) return parsed
    if (parsed.value !== undefined) parameters[name] = parsed.value
  }
  return { ok: true, value: parameters }
}

function rangeConstraint(min: number | undefined, max: number | undefined): string | undefined {
  if (min === undefined && max === undefined) return undefined
  return `范围 ${min ?? '−∞'}–${max ?? '∞'}`
}

function lengthConstraint(min: number | undefined, max: number | undefined): string | undefined {
  if (min === undefined && max === undefined) return undefined
  return `长度 ${min ?? 0}–${max ?? '∞'}`
}

export function parameterConstraintLabels(field: ModelParameterField): string[] {
  const labels: string[] = [field.required ? '必填' : '可选']
  const optional = [
    rangeConstraint(field.min, field.max),
    lengthConstraint(field.minLength, field.maxLength),
    field.enum === undefined ? undefined : `选项 ${field.enum.join(' / ')}`,
    field.default === undefined ? undefined : `默认 ${JSON.stringify(field.default)}`,
  ]
  for (const label of optional) {
    if (label !== undefined) labels.push(label)
  }
  return labels
}

export function unavailableReasonLabel(reason: string | null): string {
  if (reason === null) return '可用'
  if (reason === 'MODEL_PROFILE_DISABLED') return '模型已停用'
  if (reason === 'MODEL_AUTHORIZATION_REVOKED') return '模型授权已撤销'
  if (reason === 'MODEL_AUTHORIZATION_EXPIRED') return '模型授权已过期'
  return '模型不可用'
}

export function authorizationLabel(authorization: ModelAuthorization): string {
  if (authorization.state === 'revoked') return '已撤销'
  return authorization.authorized ? '已授权' : '已过期'
}

export function formatDateTime(value: string): string {
  return value
    .replace('T', ' ')
    .replace(/\.\d+Z$/u, 'Z')
    .replace(/Z$/u, ' UTC')
}
