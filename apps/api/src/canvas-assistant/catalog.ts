import type { AssistantToolDefinition, AssistantToolKind } from './types.ts'

const positionSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    x: { type: 'number', minimum: -1000000, maximum: 1000000 },
    y: { type: 'number', minimum: -1000000, maximum: 1000000 },
  },
  required: ['x', 'y'],
} as const

const nodeIdSchema = { type: 'string', minLength: 1, maxLength: 128 } as const

function tool(
  name: string,
  kind: AssistantToolKind,
  description: string,
  parameters: Record<string, unknown>,
): AssistantToolDefinition {
  return { name, kind, description, parameters }
}

const titleSchema = { type: 'string', minLength: 1, maxLength: 200 }
export const maxContextNodes = 120
const idsSchema = { type: 'array', maxItems: maxContextNodes, items: nodeIdSchema }
function neighbors(name: string, description: string) {
  return tool(name, 'read', description, {
    type: 'object',
    additionalProperties: false,
    properties: { nodeId: nodeIdSchema },
    required: ['nodeId'],
  })
}

const ASSISTANT_TOOLS: readonly AssistantToolDefinition[] = [
  tool(
    'get_selected_nodes',
    'read',
    '用户指向选中项时优先按画布顺序读取本轮选区摘要，未选择时返回空列表，不沿用历史选择。',
    {
      type: 'object',
      additionalProperties: false,
      properties: {},
      required: [],
    },
  ),
  neighbors('get_upstream_nodes', '读取授权范围内直接上游节点摘要'),
  neighbors('get_downstream_nodes', '读取授权范围内直接下游节点摘要'),
  neighbors('get_connected_nodes', '分别返回授权内直接上游 upstream 和下游 downstream 节点摘要'),
  tool(
    'create_primary_script_node',
    'write',
    '首次正式主剧本或总制作稿用此工具，普通笔记不要使用。提议创建 550×600 主剧本文本节点。正文同时作提示词，projectTitle 仅建议待命名项目的名称，是否采纳由本人确认，不能覆盖已命名项目。提供来源时须另获创建连线授权。',
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        title: titleSchema,
        content: { type: 'string', minLength: 1, maxLength: 20000 },
        projectTitle: titleSchema,
        sourceNodeIds: idsSchema,
      },
      required: ['title', 'content', 'projectTitle'],
    },
  ),
  tool('create_group', 'write', '仅将至少两个不同的、未分组的普通节点组成新组，保持成员位置。', {
    type: 'object',
    additionalProperties: false,
    properties: { title: titleSchema, nodeIds: { ...idsSchema, minItems: 2 } },
    required: ['nodeIds'],
  }),
  tool('get_canvas_summary', 'read', '读取已授权画布的节点与连线摘要', {
    type: 'object',
    additionalProperties: false,
    properties: {},
    required: [],
  }),
  tool(
    'query_canvas_nodes',
    'read',
    '按 ID、类型或关键字查询授权节点摘要。关键字匹配标题和正文，另有 get_node 权限时也匹配可读提示词。传 page 或 pageSize 时分页，默认第 1 页、每页 20 条。',
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        nodeId: nodeIdSchema,
        type: {
          type: 'string',
          enum: ['text', 'image', 'audio', 'video', 'config', 'group', 'panorama', 'director'],
        },
        keyword: { type: 'string', minLength: 1, maxLength: 200 },
        page: { type: 'integer', minimum: 1 },
        pageSize: { type: 'integer', minimum: 1, maximum: 50 },
      },
      required: [],
    },
  ),
  tool('get_node', 'read', '读取授权范围内的单个节点', {
    type: 'object',
    additionalProperties: false,
    properties: { nodeId: nodeIdSchema },
    required: ['nodeId'],
  }),
  tool(
    'create_text_node',
    'write',
    '创建文本节点，可用临时 nodeId 在同批后续操作中引用，永久 ID 由服务端分配',
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        title: { type: 'string', minLength: 1, maxLength: 200 },
        content: { type: 'string', maxLength: 8000 },
        nodeId: nodeIdSchema,
        position: positionSchema,
        width: { type: 'number', minimum: 1, maximum: 4000 },
        height: { type: 'number', minimum: 1, maximum: 4000 },
      },
      required: ['title', 'content', 'position'],
    },
  ),
  tool('update_text_node', 'write', '更新授权范围内文本节点的标题或正文', {
    type: 'object',
    additionalProperties: false,
    properties: {
      nodeId: nodeIdSchema,
      title: { type: 'string', minLength: 1, maxLength: 200 },
      content: { type: 'string', maxLength: 8000 },
    },
    required: ['nodeId'],
  }),
  tool('update_node', 'write', '更新授权节点的标题、位置或尺寸', {
    type: 'object',
    additionalProperties: false,
    properties: {
      nodeId: nodeIdSchema,
      title: { type: 'string', minLength: 1, maxLength: 200 },
      position: positionSchema,
      width: { type: 'number', minimum: 1, maximum: 4000 },
      height: { type: 'number', minimum: 1, maximum: 4000 },
    },
    required: ['nodeId'],
  }),
  tool('delete_node', 'write', '删除授权范围内的节点及其关联连线', {
    type: 'object',
    additionalProperties: false,
    properties: { nodeId: nodeIdSchema },
    required: ['nodeId'],
  }),
  tool('create_connection', 'write', '在授权节点之间创建连线变更', {
    type: 'object',
    additionalProperties: false,
    properties: {
      fromNodeId: nodeIdSchema,
      toNodeId: nodeIdSchema,
      fromPortId: nodeIdSchema,
      toPortId: nodeIdSchema,
    },
    required: ['fromNodeId', 'toNodeId'],
  }),
  tool('delete_connection', 'write', '删除授权节点之间的连线', {
    type: 'object',
    additionalProperties: false,
    properties: { connectionId: nodeIdSchema },
    required: ['connectionId'],
  }),
  tool('arrange_nodes', 'write', '整理授权范围内节点的位置', {
    type: 'object',
    additionalProperties: false,
    properties: {
      nodeIds: { type: 'array', minItems: 1, maxItems: 100, items: nodeIdSchema },
      columns: { type: 'integer', minimum: 1, maximum: 10 },
    },
    required: [],
  }),
]

const byName = new Map(ASSISTANT_TOOLS.map((definition) => [definition.name, definition]))

export function assistantToolNamed(name: string): AssistantToolDefinition | undefined {
  return byName.get(name)
}

export function isAssistantToolName(name: unknown): name is string {
  return typeof name === 'string' && byName.has(name)
}

export function grantedToolDefinitions(
  allowedTools: readonly string[],
  hasTurnSelection = false,
): AssistantToolDefinition[] {
  const allowed = new Set(allowedTools)
  if (!hasTurnSelection) allowed.delete('get_selected_nodes')
  return ASSISTANT_TOOLS.filter((definition) => allowed.has(definition.name))
}

export function mcpToolView(definition: AssistantToolDefinition) {
  return {
    name: definition.name,
    description: definition.description,
    inputSchema: definition.parameters,
  }
}
