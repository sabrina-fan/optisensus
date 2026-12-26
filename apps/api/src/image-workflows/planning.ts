import { planningReferences } from './references.js'
import { submitDraft, type WorkflowModels } from './model.js'
import { parseSeries } from './series-response.js'
import { assistant } from './assistant.js'
import type { ImageWorkflowStore } from '../image-workflow-store.js'
import type { ImageWorkflowRuntime } from './runtime.js'
import { imageWorkflowModelRoute } from './access.js'
import { parseImageWorkflowTemplate, renderImageWorkflowItem } from './domain.js'
import { fail, exactRecord, validText, isRecord } from './shared.js'

function optional(value: unknown) {
  if (value === undefined) return ''
  if (!validText(value, 0, 4000)) fail('INVALID_IMAGE_WORKFLOW_INPUT', '文本长度不合法')
  return value
}

function validCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 20
}

async function series(store: ImageWorkflowStore, runtime: ImageWorkflowRuntime, body: unknown) {
  const input = exactRecord(
    body,
    ['profileKey', 'idempotencyKey', 'bindingId', 'variables', 'count'],
    ['instruction', 'systemPrompt'],
    'INVALID_IMAGE_WORKFLOW_INPUT',
    '系列规划参数不合法',
  )
  const { bindingId, count } = input
  if (!validText(bindingId, 1, 128) || !validCount(count))
    fail('INVALID_IMAGE_WORKFLOW_INPUT', '系列数量或绑定不合法')
  const binding = await store.findBinding(runtime.scope, bindingId)
  if (!binding) fail('IMAGE_WORKFLOW_BINDING_NOT_FOUND', '绑定不存在')
  const template = parseImageWorkflowTemplate(binding.templateSnapshot)
  const item = renderImageWorkflowItem(template, binding.config, input.variables)
  const lines = Object.entries(item.variables)
    .filter(([, v]) => v.trim())
    .map(([key, value]) => '- ' + key + ': ' + value)
  const sections = [
    '你是多图创作策划助手。请基于工作流信息，为同一主题生成一组互相连贯但画面重点不同的图片生成提示词。',
    '必须只返回 JSON，不要 Markdown。JSON 结构为：{"items":[{"title":"第1张标题","prompt":"完整图片提示词"}]}。',
    '目标张数：' + count,
    '工作流名称：' + binding.templateName,
    '工作流分类：' + (template.category || '未分类'),
    '工作流描述：' + (template.description || '无'),
  ]
  const rule = optional(input.instruction ?? template.seriesInstruction)
  if (rule) sections.push('系列拆分规则：' + rule)
  if (lines.length) sections.push('用户输入变量：\n' + lines.join('\n'))
  sections.push(
    '基础提示词：\n' + item.prompt,
    '要求：每条 prompt 必须可以独立用于图片生成；保持统一主题、统一风格和连续叙事；避免重复构图；不要包含解释文字。',
  )
  return {
    input,
    parameters: {},
    system: optional(input.systemPrompt).trim(),
    user: sections.join('\n\n'),
    parse(answer: string) {
      if (!answer.trim()) fail('IMAGE_WORKFLOW_TEMPLATE_INVALID', '没有返回内容')
      return { drafts: parseSeries(answer, count, item.prompt) }
    },
  }
}

export async function draftWorkflow(
  deps: WorkflowModels,
  store: ImageWorkflowStore,
  runtime: ImageWorkflowRuntime,
  body: unknown,
  prompts: { workflow: string; workflowAgent: string },
) {
  const design = isRecord(body) && Object.hasOwn(body, 'prompt')
  const plan = design ? assistant(body) : await series(store, runtime, body)
  const references = await planningReferences(deps.gateway, runtime, plan.input)
  const override = (design ? prompts.workflowAgent : prompts.workflow).trim()
  const system = override || plan.system
  const messages = [{ role: 'user', content: plan.user }]
  if (system) messages.unshift({ role: 'system', content: system })
  const request = {
    purpose: 'text.generate',
    profileKey: plan.input.profileKey,
    idempotencyKey: plan.input.idempotencyKey,
    parameters: plan.parameters,
    input: { messages },
  }
  const invocation = override
    ? await submitDraft(deps, runtime, request, references)
    : await defaultDraft(deps, runtime, request, references)
  if (
    invocation.status !== 'succeeded' ||
    !isRecord(invocation.output) ||
    typeof invocation.output.text !== 'string'
  )
    fail('INVALID_IMAGE_WORKFLOW_INPUT', '未取得文本结果，请检查模型调用记录')
  return { status: 200, body: plan.parse(invocation.output.text) }
}

async function defaultDraft(
  deps: WorkflowModels,
  runtime: ImageWorkflowRuntime,
  request: object,
  references: readonly unknown[],
) {
  const route = imageWorkflowModelRoute(runtime)
  const result = references.length
    ? await deps.models.visionProjectSample(route, { ...request, references })
    : await deps.models.submitInvocation(route, request)
  return (result.body as { invocation: { status: string; output: unknown } }).invocation
}
