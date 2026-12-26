import { parseImageWorkflowTemplate } from './domain.ts'
import { fail, isRecord, exactRecord, validText } from './shared.ts'

// 产品默认正文，InfiniteCanvas service/settings.go DefaultSystemPrompts.WorkflowAgent
const instruction = `你是一个用于创建图片创作工作流的产品设计助理。请根据用户需求输出严格 JSON，不要输出 Markdown。
目标：把用户的自然语言需求整理为一个可复用的图片生成工作流。
要求：
1. 工作流必须面向同类型批量创作，变量字段要少而明确。
2. 变量名使用 snake_case，label 使用中文。
3. promptTemplate 必须使用 {{variable_name}} 引用变量。
4. 如果用户需要"多张、系列、组图、文章配图、海报组、写真组、方案集"，mode 使用 multi_image_series；否则使用 single_image。
5. config 只输出必要配置，apiMode 可为 responses、images 或 chat。
6. variables 支持 text、textarea、number、select、boolean。
7. select 类型的 options 必须是字符串数组。
8. 多图工作流必须输出 seriesConfig，用于先生成多条图片提示词草稿。
9. 输出 JSON 结构：
{
  "name": "工作流名称",
  "category": "分类",
  "description": "一句话描述",
  "mode": "single_image",
  "variables": [
    {"key":"product_name","label":"产品名称","type":"text","required":true,"defaultValue":"","options":[]}
  ],
  "config": {
    "promptTemplate": "生成提示词模板",
    "systemPrompt": "系统提示词，可空",
    "model": "",
    "apiMode": "responses",
    "size": "auto",
    "quality": "auto",
    "count": "1",
    "outputFormat": "png",
    "timeout": 600
  },
  "seriesConfig": {
    "targetCount": "4",
    "promptInstruction": "多图拆分规则，可空",
    "reviewRequired": true,
    "concurrency": "3"
  },
  "warnings": []
}`

function variable(raw: unknown) {
  if (!isRecord(raw) || typeof raw.key !== 'string')
    fail('IMAGE_WORKFLOW_TEMPLATE_INVALID', '助手返回的变量不合法')
  const { label, type, required, defaultValue, options } = raw
  return {
    key: raw.key.replace(/[^a-zA-Z0-9_-]/gu, '_') || 'var',
    label: label || undefined,
    type,
    required,
    defaultValue:
      typeof defaultValue === 'boolean' || typeof defaultValue === 'number'
        ? String(defaultValue)
        : (defaultValue ?? ''),
    options,
  }
}

export function readDesign(answer: string) {
  let raw: unknown
  try {
    raw = JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1))
  } catch {
    fail('IMAGE_WORKFLOW_TEMPLATE_INVALID', '工作流助手返回内容格式异常，请重试')
  }
  if (!isRecord(raw) || !Array.isArray(raw.variables) || !isRecord(raw.config))
    fail('IMAGE_WORKFLOW_TEMPLATE_INVALID', '助手未返回模板')
  const { promptTemplate, systemPrompt, negativePrompt } = raw.config
  const series = isRecord(raw.seriesConfig) ? raw.seriesConfig : {}
  const snapshot = {
    schema: 'optisensus.image-workflow/v1',
    variables: raw.variables.map(variable),
    promptTemplate,
    systemPrompt,
    negativePrompt,
    category: raw.category,
    description: raw.description,
    ...(raw.mode === 'multi_image_series'
      ? { seriesInstruction: series.promptInstruction ?? '', targetCount: Number(series.targetCount) || 4 }
      : {}),
  }
  parseImageWorkflowTemplate(snapshot)
  return { template: { name: validText(raw.name, 1, 100) ? raw.name : 'AI 创建工作流', snapshot } }
}

export function assistant(body: unknown) {
  const input = exactRecord(
    body,
    ['profileKey', 'idempotencyKey', 'prompt'],
    ['systemPrompt', 'references'],
    'INVALID_IMAGE_WORKFLOW_INPUT',
    '助手请求不合法',
  )
  if (!validText(input.prompt, 1, 4000) || !input.prompt.trim())
    fail('INVALID_IMAGE_WORKFLOW_INPUT', '请输入工作流需求')
  const configured = input.systemPrompt ?? instruction
  if (!validText(configured, 0, 4000) || input.systemPrompt === null)
    fail('INVALID_IMAGE_WORKFLOW_INPUT', '工作流助手专用词不合法')
  return {
    input,
    system: configured.trim() || '你是一个创意工作流设计助手。根据用户描述生成一个JSON格式的工作流模板。',
    user: input.prompt.trim(),
    parse: readDesign,
    parameters: { temperature: 0.2 },
  }
}
