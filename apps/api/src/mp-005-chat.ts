import { hasControlCharacter, hasExactKeys, isRecord } from './mp-005-contract-base.ts'

export type ChatModes = {
  readonly api: 'chat.completions'
  readonly nativeTools: boolean
  readonly strictJsonSchema: boolean
  readonly jsonSchema: boolean
  readonly promptJson: boolean
  readonly evidence: string
  readonly limitations: string
}

export type ModelResponseFormat =
  | { readonly type: 'json_object' | 'prompt_json' }
  | {
      readonly type: 'json_schema'
      readonly schema: Record<string, unknown>
      readonly strict?: boolean
      readonly name?: string
    }

function note(value: unknown): value is string {
  return (
    typeof value === 'string' && value.trim().length > 0 && value.length <= 500 && !hasControlCharacter(value)
  )
}

function readModes(value: unknown): ChatModes | undefined {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      'api',
      'nativeTools',
      'jsonSchema',
      'strictJsonSchema',
      'promptJson',
      'evidence',
      'limitations',
    ])
  )
    return undefined
  const { api, nativeTools, jsonSchema, strictJsonSchema, promptJson, evidence, limitations } = value
  if (
    api !== 'chat.completions' ||
    typeof nativeTools !== 'boolean' ||
    typeof jsonSchema !== 'boolean' ||
    typeof strictJsonSchema !== 'boolean' ||
    typeof promptJson !== 'boolean'
  )
    return undefined
  if (!note(evidence) || !note(limitations)) return undefined
  return { api, nativeTools, jsonSchema, strictJsonSchema, promptJson, evidence, limitations }
}

export function chatFields(value: Record<string, unknown>): { chatModes?: ChatModes } | undefined {
  if (!Object.hasOwn(value, 'chatModes')) return {}
  if (
    value.provider !== 'bailian' ||
    !Array.isArray(value.capabilities) ||
    !value.capabilities.includes('text.generate')
  )
    return undefined
  if (
    value.generation !== undefined ||
    (isRecord(value.providerOptions) && Object.hasOwn(value.providerOptions, 'imageResultOrigins'))
  )
    return undefined
  const chatModes = readModes(value.chatModes)
  return chatModes && { chatModes }
}

export function validChatInput(
  input: Record<string, unknown>,
): input is Record<string, unknown> & { responseFormat?: ModelResponseFormat } {
  if (['chatModes', 'response_format', 'strict'].some((key) => Object.hasOwn(input, key))) return false
  const format = input.responseFormat
  if (format === undefined) return true
  if (!isRecord(format) || input.tools !== undefined) return false
  if (format.type === 'prompt_json' || format.type === 'json_object') return hasExactKeys(format, ['type'])
  return validSchemaFormat(format)
}

function validSchemaFormat(format: Record<string, unknown>): boolean {
  if (format.type !== 'json_schema' || !isRecord(format.schema)) return false
  if (format.strict !== undefined && typeof format.strict !== 'boolean') return false
  if (
    format.name !== undefined &&
    (typeof format.name !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u.test(format.name))
  )
    return false
  return Object.keys(format).every((key) => ['type', 'name', 'strict', 'schema'].includes(key))
}
