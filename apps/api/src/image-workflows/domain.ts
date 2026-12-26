import { exactRecord, fail, hasDisallowedControl, isRecord, validText } from './shared.ts'
import type { ImageWorkflowErrorCode } from './shared.ts'

export { ImageWorkflowError } from './shared.ts'

type ImageWorkflowVariable = {
  readonly key: string
  readonly type?: 'text' | 'textarea' | 'number' | 'select' | 'boolean'
  readonly options?: string[]
  readonly label?: string
  readonly required: boolean
  readonly defaultValue?: string
}

export type ImageWorkflowTemplate = {
  readonly schema: 'optisensus.image-workflow/v1'
  readonly variables: readonly ImageWorkflowVariable[]
  readonly promptTemplate: string
  readonly category?: string
  readonly description?: string
  readonly seriesInstruction?: string
  readonly targetCount?: number
  readonly negativePrompt?: string
  readonly systemPrompt?: string
  readonly placeholders: readonly string[]
}

export type ImageWorkflowGenerationKind = 'image' | 'workflow'

export type ImageWorkflowReference = {
  readonly role: 'reference' | 'first_frame' | 'last_frame' | 'video_reference' | 'audio_reference' | 'mask'
  readonly assetId: string
  readonly versionId: string
}

export type ImageWorkflowWorkflowRef = {
  readonly key: string
  readonly version: string
}

export type ImageWorkflowConfig = {
  readonly profileKey: string
  readonly kind: ImageWorkflowGenerationKind
  readonly parameters: Record<string, unknown>
  readonly references: readonly ImageWorkflowReference[]
  readonly aspectRatio?: string
  readonly count?: number
  readonly workflow?: ImageWorkflowWorkflowRef
}

export type RenderedImageWorkflowItem = {
  readonly variables: Record<string, string>
  readonly prompt: string
  readonly parameters: Record<string, unknown>
}

export type ImageWorkflowItemStatus = 'pending' | 'running' | 'succeeded' | 'failed' | 'cancelled'
export type ImageWorkflowRunStatus = 'pending' | 'running' | 'succeeded' | 'partial' | 'failed' | 'cancelled'

export type ImageWorkflowProgress = {
  readonly total: number
  readonly pending: number
  readonly running: number
  readonly succeeded: number
  readonly failed: number
  readonly cancelled: number
}

const TEMPLATE_SCHEMA = 'optisensus.image-workflow/v1'
const VARIABLE_KEY = /^[\w.-]{1,32}$/u
const PLACEHOLDER = /\{\{\s*([\w.-]+)\s*\}\}/gu

function placeholderNames(text: string, code: ImageWorkflowErrorCode, message: string): string[] {
  const names: string[] = []
  for (const match of text.matchAll(PLACEHOLDER)) names.push(match[1]!)
  const residual = text.replace(PLACEHOLDER, '')
  if (residual.includes('{{') || residual.includes('}}')) fail(code, message)
  return names
}

function variableKeyOf(value: unknown): string {
  if (!validText(value, 1, 32) || !VARIABLE_KEY.test(value) || value === '__proto__') {
    fail('IMAGE_WORKFLOW_TEMPLATE_INVALID', '图片工作流模板变量键不合法')
  }
  return value
}

function variableLabelOf(value: unknown): string | undefined {
  if (value === undefined) return undefined
  if (!validText(value, 1, 40) || hasDisallowedControl(value)) {
    fail('IMAGE_WORKFLOW_TEMPLATE_INVALID', '图片工作流模板变量标签不合法')
  }
  return value
}

function variableRequiredOf(value: unknown): boolean {
  if (value === undefined) return true
  if (typeof value !== 'boolean') {
    fail('IMAGE_WORKFLOW_TEMPLATE_INVALID', '图片工作流模板变量必填标记不合法')
  }
  return value
}

function variableDefaultOf(value: unknown): string | undefined {
  if (value === undefined) return undefined
  if (!validText(value, 0, 500) || hasDisallowedControl(value)) {
    fail('IMAGE_WORKFLOW_TEMPLATE_INVALID', '图片工作流模板变量默认值不合法')
  }
  return value
}

function variableOptions(record: Record<string, unknown>): {
  type: ImageWorkflowVariable['type']
  options: string[] | undefined
} {
  const { type, options } = record
  if (
    type !== undefined &&
    type !== 'boolean' &&
    type !== 'number' &&
    type !== 'select' &&
    type !== 'text' &&
    type !== 'textarea'
  )
    fail('IMAGE_WORKFLOW_TEMPLATE_INVALID', '变量类型不支持')
  return { type, options: parseOptions(options) }
}
function parseOptions(options: unknown) {
  if (
    options !== undefined &&
    (!Array.isArray(options) ||
      options.length > 100 ||
      !options.every((v: unknown): v is string => validText(v, 1, 500) && !hasDisallowedControl(v)))
  )
    fail('IMAGE_WORKFLOW_TEMPLATE_INVALID', '选项不合法')
  return options
}

function parseVariable(value: unknown): ImageWorkflowVariable {
  const record = exactRecord(
    value,
    ['key'],
    ['label', 'required', 'defaultValue', 'type', 'options'],
    'IMAGE_WORKFLOW_TEMPLATE_INVALID',
    '图片工作流模板变量不合法',
  )
  const key = variableKeyOf(record.key)
  const label = variableLabelOf(record.label)
  const required = variableRequiredOf(record.required)
  const { type, options } = variableOptions(record)
  const initial = variableDefaultOf(record.defaultValue)
  const defaultValue = type === 'boolean' && !initial ? 'false' : initial
  return {
    key,
    ...(type === undefined ? {} : { type }),
    ...(options === undefined ? {} : { options }),
    ...(label === undefined ? {} : { label }),
    required,
    ...(defaultValue === undefined ? {} : { defaultValue }),
  }
}

function seriesCount(value: unknown) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 20)
    fail('IMAGE_WORKFLOW_TEMPLATE_INVALID', '张数不合法')
  return value
}

function templateDetails(record: Record<string, unknown>) {
  const result: Record<string, string | number> = {}
  for (const key of ['category', 'description', 'seriesInstruction', 'negativePrompt', 'systemPrompt']) {
    const value = record[key]
    if (value === undefined) continue
    if (!validText(value, 0, key === 'category' ? 200 : 4000) || hasDisallowedControl(value))
      fail('IMAGE_WORKFLOW_TEMPLATE_INVALID', '工作流文本不合法')
    result[key] = value
  }
  if (record.targetCount !== undefined) result.targetCount = seriesCount(record.targetCount)
  return result
}

export function parseImageWorkflowTemplate(snapshot: unknown): ImageWorkflowTemplate {
  const record = exactRecord(
    snapshot,
    ['schema', 'variables', 'promptTemplate'],
    ['negativePrompt', 'systemPrompt', 'category', 'description', 'seriesInstruction', 'targetCount'],
    'IMAGE_WORKFLOW_TEMPLATE_INVALID',
    '图片工作流模板快照不合法',
  )
  if (record.schema !== TEMPLATE_SCHEMA) {
    fail('IMAGE_WORKFLOW_TEMPLATE_INVALID', '图片工作流模板快照版本不受支持')
  }
  if (!Array.isArray(record.variables) || record.variables.length < 1 || record.variables.length > 8) {
    fail('IMAGE_WORKFLOW_TEMPLATE_INVALID', '图片工作流模板变量数量不合法')
  }
  const variables = record.variables.map(parseVariable)
  const keys = new Set<string>()
  for (const variable of variables) {
    if (keys.has(variable.key)) fail('IMAGE_WORKFLOW_TEMPLATE_INVALID', '图片工作流模板变量键重复')
    keys.add(variable.key)
  }
  if (!validText(record.promptTemplate, 1, 4000)) {
    fail('IMAGE_WORKFLOW_TEMPLATE_INVALID', '图片工作流提示词模板不合法')
  }
  const placeholders = placeholderNames(
    record.promptTemplate,
    'IMAGE_WORKFLOW_TEMPLATE_INVALID',
    '图片工作流提示词模板占位符不合法',
  )
  if (placeholders.some((name) => !keys.has(name))) {
    fail('IMAGE_WORKFLOW_TEMPLATE_INVALID', '图片工作流提示词模板引用了未声明变量')
  }
  return {
    ...templateDetails(record),
    schema: TEMPLATE_SCHEMA,
    variables,
    promptTemplate: record.promptTemplate,
    placeholders,
  }
}

function renderText(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(PLACEHOLDER, (_match, key: string) => {
    if (!Object.hasOwn(values, key)) {
      fail('IMAGE_WORKFLOW_ITEM_VARIABLES_INVALID', '图片工作流运行项引用了未声明变量')
    }
    return values[key] ?? ''
  })
}

function renderParameters(value: unknown, values: Readonly<Record<string, string>>): unknown {
  if (typeof value === 'string') return renderText(value, values)
  if (Array.isArray(value)) return value.map((item) => renderParameters(item, values))
  if (isRecord(value) && Object.keys(value).length > 0) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, renderParameters(item, values)]),
    )
  }
  return value
}

function variableValue(variable: ImageWorkflowVariable, input: Record<string, unknown>): string {
  const value = Object.hasOwn(input, variable.key) ? input[variable.key] : (variable.defaultValue ?? '')
  if (!validText(value, 0, 500) || hasDisallowedControl(value))
    fail('IMAGE_WORKFLOW_ITEM_VARIABLES_INVALID', '图片工作流运行项变量值不合法')
  if (variable.required && !value.trim())
    fail('IMAGE_WORKFLOW_ITEM_VARIABLES_INVALID', '图片工作流运行项缺少必填变量')
  return value
}

function resolvedVariables(
  template: ImageWorkflowTemplate,
  input: Record<string, unknown>,
): Record<string, string> {
  const known = new Set(template.variables.map((variable) => variable.key))
  for (const key of Object.keys(input)) {
    if (!known.has(key)) fail('IMAGE_WORKFLOW_ITEM_VARIABLES_INVALID', '图片工作流运行项包含未知变量')
  }
  return Object.fromEntries(
    template.variables.map((variable) => [variable.key, variableValue(variable, input)]),
  )
}

function templatePrompt(template: ImageWorkflowTemplate, resolved: Record<string, string>) {
  const formatted = { ...resolved }
  for (const variable of template.variables) {
    if (variable.type === 'boolean')
      formatted[variable.key] = resolved[variable.key] === 'true' ? '开启' : '关闭'
  }
  const main = renderText(template.promptTemplate, formatted).trim()
  const negative = template.negativePrompt?.trim()
  return negative ? main + '\n\n避免：' + negative : main
}

function imageParameters(
  template: ImageWorkflowTemplate,
  rendered: Record<string, unknown>,
  prompt: string,
  series: boolean,
) {
  const current = series ? undefined : rendered.prompt
  if (current !== undefined && typeof current !== 'string') return rendered
  const negative = template.negativePrompt?.trim()
  const explicit = current?.trim()
  const content = explicit
    ? [current, negative ? '避免：' + negative : ''].filter(Boolean).join('\n\n')
    : prompt
  return { ...rendered, prompt: [template.systemPrompt?.trim(), content].filter(Boolean).join('\n\n') }
}

export function renderImageWorkflowItem(
  template: ImageWorkflowTemplate,
  config: ImageWorkflowConfig,
  variables: unknown,
  acceptsPrompt = true,
  seriesPrompt?: string,
): RenderedImageWorkflowItem {
  if (!isRecord(variables)) {
    fail('IMAGE_WORKFLOW_ITEM_VARIABLES_INVALID', '图片工作流运行项变量必须是对象')
  }
  const resolved = resolvedVariables(template, variables)
  const prompt = seriesPrompt?.trim() ?? templatePrompt(template, resolved)
  if (prompt.trim().length === 0) {
    fail('IMAGE_WORKFLOW_ITEM_VARIABLES_INVALID', '图片工作流运行项提示词为空')
  }
  const rendered = renderParameters(config.parameters, resolved)
  if (!isRecord(rendered)) {
    fail('IMAGE_WORKFLOW_ITEM_VARIABLES_INVALID', '图片工作流运行项参数不合法')
  }
  const parameters = acceptsPrompt
    ? imageParameters(template, rendered, prompt, seriesPrompt !== undefined)
    : rendered
  return { variables: resolved, prompt, parameters }
}

export function deriveImageWorkflowProgress(
  items: readonly { readonly status: string }[],
): ImageWorkflowProgress {
  const progress = {
    total: items.length,
    pending: 0,
    running: 0,
    succeeded: 0,
    failed: 0,
    cancelled: 0,
  }
  for (const item of items) {
    if (item.status === 'pending') progress.pending += 1
    else if (item.status === 'running') progress.running += 1
    else if (item.status === 'succeeded') progress.succeeded += 1
    else if (item.status === 'failed') progress.failed += 1
    else if (item.status === 'cancelled') progress.cancelled += 1
    else progress.pending += 1
  }
  return progress
}

export function deriveImageWorkflowStatus(progress: ImageWorkflowProgress): ImageWorkflowRunStatus {
  if (progress.running > 0) return 'running'
  if (progress.pending > 0) return 'pending'
  if (progress.total > 0 && progress.succeeded === progress.total) return 'succeeded'
  if (progress.cancelled === progress.total) return 'cancelled'
  if (progress.succeeded > 0) return 'partial'
  return 'failed'
}
