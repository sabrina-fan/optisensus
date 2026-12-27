import type { SimModeOutcome, SimUsage } from './mp-005-simulator-types.mts'
import { isRecord } from './mp-005-simulator-shared.mts'
import { outcome } from './mp-005-simulator-outcome.mts'
import { matchesSchema, parseJsonText } from './mp-005-simulator-schema.mts'

type RawToolCall = Record<string, unknown>

const TOOLS_USAGE: SimUsage = {
  inputTokens: 17,
  outputTokens: 6,
  totalTokens: 23,
  providerFeeMicros: 31,
}

function normalizeToolCall(
  raw: RawToolCall,
  tools: readonly Record<string, unknown>[],
  id = 'call-1',
): Record<string, unknown> | undefined {
  const tool = tools.find((item) => item.name === raw.name)
  if (!tool) return undefined
  const parsed = typeof raw.arguments === 'string' ? parseJsonText(raw.arguments) : raw.arguments
  if (!isRecord(parsed)) return undefined
  if (!matchesSchema(tool.parameters, parsed)) return undefined
  return { id, name: raw.name, arguments: parsed }
}

function toolCallFor(modelId: string, firstName: string): RawToolCall {
  if (modelId.includes('tools-undeclared')) {
    return { id: 'call-1', name: 'unknown_tool', arguments: { title: '合成标题', count: 2 } }
  }
  if (modelId.includes('tools-badjson')) {
    return { id: 'call-1', name: firstName, arguments: 'not-json' }
  }
  if (modelId.includes('tools-invalid')) {
    return { id: 'call-1', name: firstName, arguments: { title: '', count: 'two' } }
  }
  return {
    id: 'call-1',
    name: firstName,
    arguments: JSON.stringify({ title: '合成标题', count: 2 }),
  }
}

function createTextCall(): RawToolCall {
  return {
    id: 'call-1',
    name: 'create_text_node',
    arguments: { title: '合成画布笔记', content: '助手合成的正文', position: { x: 120, y: 80 } },
  }
}

const CANVAS_SCENARIOS: readonly (readonly [string, readonly RawToolCall[]])[] = [
  [
    'canvas-batch-invalid',
    [
      createTextCall(),
      { id: 'call-2', name: 'create_connection', arguments: { fromNodeId: 'text-1', toNodeId: 'text-1' } },
    ],
  ],
  ['canvas-create', [createTextCall()]],
  [
    'canvas-update-forbidden',
    [{ id: 'call-1', name: 'update_node', arguments: { nodeId: 'video-1', title: '越界标题' } }],
  ],
  [
    'canvas-update',
    [
      {
        id: 'call-1',
        name: 'update_text_node',
        arguments: { nodeId: 'text-1', title: '助手更新标题', content: '助手更新正文' },
      },
    ],
  ],
  [
    'canvas-undeclared',
    [{ id: 'call-1', name: 'update_node', arguments: { nodeId: 'text-1', title: '未授权更新' } }],
  ],
  [
    'canvas-delete-connection',
    [{ id: 'call-1', name: 'delete_connection', arguments: { connectionId: 'edge-1' } }],
  ],
  [
    'canvas-group-delete-batch',
    [
      { id: 'call-1', name: 'delete_node', arguments: { nodeId: 'group-g' } },
      {
        id: 'call-2',
        name: 'create_text_node',
        arguments: { title: '批内新节点', content: '批内新正文', position: { x: 900, y: 80 } },
      },
    ],
  ],
  ['canvas-group-delete', [{ id: 'call-1', name: 'delete_node', arguments: { nodeId: 'group-g' } }]],
  ['canvas-delete', [{ id: 'call-1', name: 'delete_node', arguments: { nodeId: 'text-1' } }]],
  [
    'canvas-connect-self',
    [{ id: 'call-1', name: 'create_connection', arguments: { fromNodeId: 'text-1', toNodeId: 'text-1' } }],
  ],
  [
    'canvas-connect',
    [{ id: 'call-1', name: 'create_connection', arguments: { fromNodeId: 'text-1', toNodeId: 'text-2' } }],
  ],
  ['canvas-arrange', [{ id: 'call-1', name: 'arrange_nodes', arguments: { columns: 2 } }]],
  ['canvas-query', [{ id: 'call-1', name: 'query_canvas_nodes', arguments: { keyword: '合成' } }]],
  ['canvas-get-node', [{ id: 'call-1', name: 'get_node', arguments: { nodeId: 'text-1' } }]],
  [
    'canvas-media-info',
    [
      { id: 'config', name: 'get_generation_config', arguments: {} },
      { id: 'task', name: 'get_generation_task', arguments: { nodeId: 'sample' } },
      { id: 'alias', name: 'get_media_task_status', arguments: { nodeId: 'sample' } },
    ],
  ],
  [
    'canvas-task-pair',
    [
      { id: 'task', name: 'get_generation_task', arguments: { nodeId: 'sample' } },
      { id: 'alias', name: 'get_media_task_status', arguments: { nodeId: 'sample' } },
    ],
  ],
  ['canvas-config-read', [{ id: 'config', name: 'get_generation_config', arguments: {} }]],
  ['canvas-summary', [{ id: 'call-1', name: 'get_canvas_summary', arguments: {} }]],
]

function canvasRawCalls(modelId: string): readonly RawToolCall[] | undefined {
  const match = CANVAS_SCENARIOS.find(([key]) => modelId.includes(key))
  return match?.[1]
}

function isReadToolReply(messages: unknown, name: unknown): boolean {
  const last: unknown = Array.isArray(messages) ? messages.at(-1) : undefined
  return (
    isRecord(last) &&
    last.role === 'tool' &&
    typeof name === 'string' &&
    last.name === name &&
    [
      'get_media_task_status',
      'get_generation_task',
      'get_generation_config',
      'get_canvas_summary',
      'get_node',
      'query_canvas_nodes',
    ].includes(name)
  )
}

function interactionCalls(messages: unknown): RawToolCall[] {
  const last: unknown = Array.isArray(messages) ? messages.at(-1) : undefined
  const text = isRecord(last) ? String(last.content) : ''
  if (text.startsWith('请帮我梳理方向'))
    return [
      {
        name: 'present_choices',
        arguments: {
          questions: [
            { question: '方向', options: ['生成', '讨论'] },
            { question: '风格', options: ['写实', '插画'] },
          ],
        },
      },
    ]
  if (text.startsWith('记录创作阶段'))
    return [
      {
        name: 'set_agent_state',
        arguments: {
          phase: 'script',
          brief: '冬日剧本',
          referenceNodeIds: ['text-1'],
          targetDurationSeconds: 12,
          approvedPlan: '雪景开场',
          approvedNodeIds: ['text-1'],
        },
      },
    ]
  return []
}

function canvasToolOutcome(
  modelId: string,
  tools: readonly Record<string, unknown>[],
  messages: unknown,
): SimModeOutcome | undefined {
  const rawCalls =
    modelId === 'synthetic-canvas-dialog-v1' ? interactionCalls(messages) : canvasRawCalls(modelId)
  if (rawCalls === undefined) return undefined
  if (isReadToolReply(messages, rawCalls.at(-1)?.name)) {
    return outcome('succeeded', { text: '已读取画布', toolCalls: [] }, TOOLS_USAGE)
  }
  const normalized: Record<string, unknown>[] = []
  for (const [index, raw] of rawCalls.entries()) {
    const call = normalizeToolCall(raw, tools, `call-${index + 1}`)
    if (call === undefined) {
      return outcome('failed', { text: '调用画布工具', toolCalls: [] }, TOOLS_USAGE, {
        code: 'MODEL_TOOL_ARGUMENTS_INVALID',
        retryable: false,
      })
    }
    normalized.push(call)
  }
  return outcome('succeeded', { text: '已完成画布工具调用', toolCalls: normalized }, TOOLS_USAGE)
}

export function toolOutcome(modelId: string, input: Record<string, unknown>): SimModeOutcome {
  const tools = Array.isArray(input.tools) ? input.tools.filter(isRecord) : []
  if (modelId.includes('canvas-')) {
    const canvasOutcome = canvasToolOutcome(modelId, tools, input.messages)
    if (canvasOutcome !== undefined) return canvasOutcome
  }
  const firstName = typeof tools[0]?.name === 'string' ? tools[0].name : ''
  const normalized = normalizeToolCall(toolCallFor(modelId, firstName), tools)
  if (normalized === undefined) {
    return outcome('failed', { text: '调用工具', toolCalls: [] }, TOOLS_USAGE, {
      code: 'MODEL_TOOL_ARGUMENTS_INVALID',
      retryable: false,
    })
  }
  return outcome('succeeded', { text: '调用工具', toolCalls: [normalized] }, TOOLS_USAGE)
}
