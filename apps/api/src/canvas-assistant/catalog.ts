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
  neighbors('get_upstream_nodes', '用户问来源、上一步或依赖时，读取指定节点所有直接上游的授权摘要'),
  neighbors('get_downstream_nodes', '用户问结果、后续或影响时，读取指定节点所有直接下游的授权摘要'),
  neighbors(
    'get_connected_nodes',
    '用户问前后关联或上下游时，分别返回授权内直接上游 upstream 和下游 downstream 节点摘要',
  ),
  tool(
    'create_primary_script_node',
    'write',
    '仅用于新创作流程首次创建正式主剧本或总制作稿，固定 550×600；不得用于普通笔记，已有正式剧本时不重建。正文同时作提示词，projectTitle 仅建议待命名项目的名称，是否采纳由本人确认，不能覆盖已命名项目。提供来源时须另获创建连线授权',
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
  tool(
    'get_canvas_summary',
    'read',
    '用户问当前画布、已有内容或整体进度时，读取授权画布的节点与连线摘要；模型配置和任务状态须用本轮授权的其他查询工具，未授权不得推测',
    {
      type: 'object',
      additionalProperties: false,
      properties: {},
      required: [],
    },
  ),
  tool(
    'query_canvas_nodes',
    'read',
    '默认上下文没有目标节点 ID 时，按 ID、类型或关键字只读查询授权节点摘要；找到 ID 后用 get_node 读取详情。关键字匹配标题和正文，另有 get_node 权限时也匹配可读提示词。传 page 或 pageSize 时分页，默认第 1 页、每页 20 条',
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
    '创建镜头、角色、产品、场景、声音说明或其他普通文本节点；不得用于首次正式主剧本或总制作稿，该用途改用 create_primary_script_node。省略位置时自动放置。sourceNodeIds 按直接来源顺序建立连线，需另获创建连线授权，不要重复连线。临时 nodeId 仅供同批后续引用，永久 ID 由服务端分配',
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        title: { type: 'string', minLength: 1, maxLength: 200 },
        content: { type: 'string', maxLength: 8000 },
        nodeId: nodeIdSchema,
        sourceNodeIds: idsSchema,
        position: positionSchema,
        width: { type: 'number', minimum: 1, maximum: 4000 },
        height: { type: 'number', minimum: 1, maximum: 4000 },
      },
      required: ['title', 'content'],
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
  tool('update_node', 'write', '更新授权节点的标题、位置或尺寸；不允许任意字段覆盖', {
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
  tool('delete_node', 'write', '仅在用户明确要求时删除授权范围内的节点及其关联连线', {
    type: 'object',
    additionalProperties: false,
    properties: { nodeId: nodeIdSchema },
    required: ['nodeId'],
  }),
  tool(
    'create_connection',
    'write',
    '在授权节点之间创建有向来源连线；不得自连、连接分组节点或配置节点互连，也不得重复。省略端口时使用节点默认端口',
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        fromNodeId: nodeIdSchema,
        toNodeId: nodeIdSchema,
        fromPortId: nodeIdSchema,
        toPortId: nodeIdSchema,
      },
      required: ['fromNodeId', 'toNodeId'],
    },
  ),
  tool('delete_connection', 'write', '仅在用户明确要求时删除授权节点之间的指定真实连线，保留两端节点', {
    type: 'object',
    additionalProperties: false,
    properties: { connectionId: nodeIdSchema },
    required: ['connectionId'],
  }),
  tool(
    'arrange_nodes',
    'write',
    '用户明确要求整理时，整理授权范围内节点的位置；省略 nodeIds 时按本轮范围整理顶层节点，columns 可选 1–10',
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        nodeIds: { type: 'array', minItems: 1, maxItems: 100, items: nodeIdSchema },
        columns: { type: 'integer', minimum: 1, maximum: 10 },
      },
      required: [],
    },
  ),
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
