import type { AssistantToolDefinition, AssistantToolKind } from './types.ts'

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
  tool('get_selected_nodes', 'read', '读取用户当前选中的真实画布节点。', {
    type: 'object',
    additionalProperties: false,
    properties: {},
    required: [],
  }),
  neighbors(
    'get_upstream_nodes',
    '读取指定节点的所有直接上游节点。用户问来源、上一步或依赖时使用，仅返回授权摘要。',
  ),
  neighbors(
    'get_downstream_nodes',
    '读取指定节点的所有直接下游节点。用户问结果、后续或影响时使用，仅返回授权摘要。',
  ),
  neighbors('get_connected_nodes', '读取指定节点直接连接的上下游节点。'),
  tool(
    'create_primary_script_node',
    'write',
    '仅用于新创作流程首次创建正式主剧本或总制作稿，固定使用主剧本节点尺寸。尺寸为 550×600；不得用于普通笔记，已有正式剧本时不重建。正文同时作提示词，projectTitle 仅建议待命名项目的名称，是否采纳由本人确认，不能覆盖已命名项目。提供来源时须另获创建连线授权',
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
  tool('create_group', 'write', '把两个或更多节点放进本项目 group 节点。', {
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
    '当默认上下文中没有目标节点 ID 时，按 ID、关键词或类型只读查询画布节点；找到 ID 后再用 get_node 读取详情。',
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        nodeId: nodeIdSchema,
        keyword: { type: 'string', minLength: 1, maxLength: 200 },
        type: {
          type: 'string',
          enum: ['text', 'image', 'audio', 'video', 'config', 'group', 'panorama', 'director'],
        },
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
    '创建镜头、角色、产品、场景、声音说明和其他普通文本节点；不得用于首次正式主剧本。首次正式主剧本或总制作稿改用 create_primary_script_node。省略位置时自动放置。sourceNodeIds 按直接来源顺序建立连线，需另获创建连线授权，不要重复连线。',
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        title: { type: 'string', minLength: 1, maxLength: 200 },
        content: { type: 'string', maxLength: 8000 },
        sourceNodeIds: idsSchema,
      },
      required: ['title', 'content'],
    },
  ),
  tool('update_text_node', 'write', '更新现有文本节点的标题或正文。', {
    type: 'object',
    additionalProperties: false,
    properties: {
      nodeId: nodeIdSchema,
      title: { type: 'string', minLength: 1, maxLength: 200 },
      content: { type: 'string', maxLength: 8000 },
    },
    required: ['nodeId'],
  }),
  tool('update_node', 'write', '只更新现有节点标题；不允许任意字段覆盖。', {
    type: 'object',
    additionalProperties: false,
    properties: { nodeId: nodeIdSchema, title: titleSchema },
    required: ['nodeId', 'title'],
  }),
  tool(
    'delete_node',
    'write',
    '使用画布现有删除链路删除节点及关联连线。仅在用户明确要求时删除授权范围内的节点。',
    {
      type: 'object',
      additionalProperties: false,
      properties: { nodeId: nodeIdSchema },
      required: ['nodeId'],
    },
  ),
  tool(
    'create_connection',
    'write',
    '在两个真实节点之间创建来源连线。仅限已授权的起点与终点，按指定方向连接；不得自连、连接分组节点或配置节点互连，也不得重复。使用节点默认端口。',
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        fromNodeId: nodeIdSchema,
        toNodeId: nodeIdSchema,
      },
      required: ['fromNodeId', 'toNodeId'],
    },
  ),
  tool(
    'delete_connection',
    'write',
    '删除指定真实连线。仅在用户明确要求时删除授权节点之间的连线，保留两端节点。',
    {
      type: 'object',
      additionalProperties: false,
      properties: { connectionId: nodeIdSchema },
      required: ['connectionId'],
    },
  ),
  tool(
    'arrange_nodes',
    'write',
    '整理指定节点；不传 nodeIds 时整理当前画布顶层节点。仅限本人明确要求的授权范围，选区模式只整理所选节点。',
    {
      type: 'object',
      additionalProperties: false,
      properties: {
        nodeIds: { type: 'array', minItems: 1, maxItems: 100, items: nodeIdSchema },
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

const positionSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    x: { type: 'number', minimum: -1000000, maximum: 1000000 },
    y: { type: 'number', minimum: -1000000, maximum: 1000000 },
  },
  required: ['x', 'y'],
} as const

// 已有 MCP 客户端的编辑参数仅在 MCP 声明中保留，模型回合不可借用。
const layout = {
  position: positionSchema,
  width: { type: 'number', minimum: 1, maximum: 4000 },
  height: { type: 'number', minimum: 1, maximum: 4000 },
}
const mcpExtras = new Map<string, Record<string, unknown>>([
  ['update_node', layout],
  ['create_text_node', { ...layout, nodeId: nodeIdSchema }],
  ['arrange_nodes', { columns: { type: 'integer', minimum: 1, maximum: 10 } }],
  ['create_connection', { fromPortId: nodeIdSchema, toPortId: nodeIdSchema }],
])
export function mcpToolView({ name, description, parameters }: AssistantToolDefinition) {
  const extra = mcpExtras.get(name)
  if (!extra) return { name, description, inputSchema: parameters }
  const properties = { ...(parameters.properties as Record<string, unknown>), ...extra }
  const update = name === 'update_node'
  return {
    name,
    description: update ? '更新授权节点的标题、位置或尺寸；不允许任意字段覆盖' : description,
    inputSchema: { ...parameters, properties, required: update ? ['nodeId'] : parameters.required },
  }
}
