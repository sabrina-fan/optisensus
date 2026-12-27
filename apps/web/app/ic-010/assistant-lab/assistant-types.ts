import { mediaTools } from './media-tools.ts'
import type { CanvasDocument } from '../../../lib/canvas-archive-types.ts'
import type { ModelCapability } from '../../../lib/model-settings-types.ts'

export type AssistantWorkspaceOption = {
  id: string
  name: string
  role: string
  canWrite: boolean
}

export type AssistantToolOption = {
  name: string
  label: string
  kind: 'read' | 'write'
}

export const ASSISTANT_TOOL_OPTIONS: readonly AssistantToolOption[] = [
  { name: 'present_choices', label: '会话选择题（仅助手）', kind: 'read' },
  { name: 'set_agent_state', label: '记录创作阶段（仅助手）', kind: 'write' },
  { name: 'get_canvas_summary', label: '读取画布摘要', kind: 'read' },
  { name: 'query_canvas_nodes', label: '筛选画布节点', kind: 'read' },
  { name: 'get_node', label: '读取单个节点', kind: 'read' },
  { name: 'get_generation_config', label: '查询可用生成档案（仅助手）', kind: 'read' },
  { name: 'get_generation_task', label: '查询节点生成任务（仅助手）', kind: 'read' },
  { name: 'get_media_task_status', label: '查询媒体任务状态（仅助手）', kind: 'read' },
  { name: 'get_selected_nodes', label: '读取本轮选区摘要', kind: 'read' },
  { name: 'get_upstream_nodes', label: '查看直接上游', kind: 'read' },
  { name: 'get_downstream_nodes', label: '查看直接下游', kind: 'read' },
  { name: 'get_connected_nodes', label: '查看上下游节点', kind: 'read' },
  { name: 'create_primary_script_node', label: '创建主剧本', kind: 'write' },
  { name: 'create_group', label: '创建分组', kind: 'write' },
  { name: 'create_text_node', label: '创建文本节点', kind: 'write' },
  { name: 'update_text_node', label: '更新文本节点', kind: 'write' },
  { name: 'update_node', label: '更新节点标题/位置/尺寸', kind: 'write' },
  { name: 'delete_node', label: '删除节点', kind: 'write' },
  { name: 'create_connection', label: '创建连线', kind: 'write' },
  { name: 'delete_connection', label: '删除连线', kind: 'write' },
  ...mediaTools.map(({ name, label }) => ({ name, label, kind: 'write' as const })),
  { name: 'arrange_nodes', label: '排列节点', kind: 'write' },
]

export type AssistantGrant = {
  id: string
  canvasId: string
  allowedTools: string[]
  allowedNodeIds: string[]
  status: 'active' | 'revoked'
  revision: number
  createdAt: string
  updatedAt: string
  revokedAt: string | null
}

export type AssistantOperation = {
  tool: string
  kind: 'read' | 'write'
  targetIds: string[]
  suggestedProjectTitle?: string
  summary: string
}

export type AssistantPreview = {
  addedNodeIds: string[]
  updatedNodeIds: string[]
  removedNodeIds: string[]
  addedEdgeIds: string[]
  removedEdgeIds: string[]
}

export type AssistantChange = {
  id: string
  canvasId: string
  grantId: string
  baseVersion: number
  status: 'pending' | 'applied' | 'rejected' | 'undone'
  summary: string
  operations: AssistantOperation[]
  preview: AssistantPreview
  appliedVersion: number | null
  createdAt: string
  updatedAt: string
  confirmedAt: string | null
  undoneAt: string | null
}

export type AssistantChangeDetail = AssistantChange & {
  beforeDocument: CanvasDocument
  afterDocument: CanvasDocument
}

export type AssistantAudit = {
  id: string
  canvasId: string
  grantId: string | null
  changeId: string | null
  action: string
  outcome: 'ok' | 'denied' | 'error'
  toolName: string | null
  reason: string | null
  details: Record<string, unknown>
  traceId: string | null
  createdAt: string
}

export type AssistantToolResult = {
  callId: string
  name: string
  kind: 'read' | 'write'
  result: unknown
}

export type TurnScope =
  | { mode: 'read' | 'edit' | 'selected' | 'all' }
  | { mode: 'deleteNode' | 'deleteEdge'; id: string }

export type AssistantRunResponse = {
  interaction: import('./dialog-interaction.ts').Interaction
  contextStart: number
  checkpointThrough: number
  summaryCount: number
  status: 'ok'
  reply: string
  invocation: {
    invocationId: string
    status: string
    profileKey: string
    provider: string
    modelId: string
    usage: unknown
  }
  toolResults: AssistantToolResult[]
  change: AssistantChange | null
  canvasVersion: number
}

type AssistantFailure = { status: number; code: string; message: string }
export type AssistantResult<T> = { ok: true; value: T } | { ok: false; error: AssistantFailure }

export const CHANGE_STATUS_LABELS: Readonly<Record<AssistantChange['status'], string>> = {
  pending: '待确认',
  applied: '已应用',
  rejected: '已拒绝',
  undone: '已撤销',
}

export const AUDIT_OUTCOME_LABELS: Readonly<Record<AssistantAudit['outcome'], string>> = {
  ok: '成功',
  denied: '拒绝',
  error: '失败',
}

export function syntheticCanvasDocument(): CanvasDocument {
  return {
    viewport: { x: 0, y: 0, k: 1 },
    backgroundMode: 'lines',
    showImageInfo: false,
    nodes: [
      {
        id: 'text-1',
        type: 'text',
        title: '合成笔记',
        position: { x: 0, y: 0 },
        width: 340,
        height: 240,
        ports: [
          { id: 'in', direction: 'input', mediaType: 'text' },
          { id: 'out', direction: 'output', mediaType: 'text' },
        ],
        metadata: { content: '合成正文', status: 'success', fontSize: 14 },
      },
      {
        id: 'text-2',
        type: 'text',
        title: '第二段',
        position: { x: 420, y: 0 },
        width: 340,
        height: 240,
        ports: [
          { id: 'in', direction: 'input', mediaType: 'text' },
          { id: 'out', direction: 'output', mediaType: 'text' },
        ],
        metadata: { content: '第二段正文', status: 'success', fontSize: 14 },
      },
    ],
    edges: [
      {
        id: 'edge-1',
        fromNodeId: 'text-1',
        fromPortId: 'out',
        toNodeId: 'text-2',
        toPortId: 'in',
      },
    ],
    media: [],
    chatSessions: [],
    activeChatId: null,
    agentConfig: null,
    autoTitlePending: false,
    sidePanel: { open: true, width: 280 },
    agentPanel: { open: false, width: 390 },
  }
}

function parameterValue(
  name: string,
  field: ModelCapability['parameters'][string],
  message: string,
): unknown {
  if (field.default !== undefined) return field.default
  if (!field.required) return undefined
  if (field.type === 'string') {
    const max = field.maxLength === undefined ? 4000 : Math.max(1, Math.min(field.maxLength, 4000))
    return message.trim().slice(0, max) || '请分析当前画布'
  }
  if (field.type === 'enum') return field.enum?.[0]
  if (field.type === 'boolean') return false
  return field.min ?? 0
}

export function buildModelParameters(capability: ModelCapability, message: string): Record<string, unknown> {
  const parameters: Record<string, unknown> = {}
  for (const [name, field] of Object.entries(capability.parameters)) {
    const value = parameterValue(name, field, message)
    if (value !== undefined) parameters[name] = value
  }
  return parameters
}

export function documentNodeLines(document: CanvasDocument): string[] {
  return document.nodes.map((node) => {
    const content =
      typeof node.metadata.content === 'string' && node.metadata.content.length > 0
        ? ` · ${node.metadata.content}`
        : ''
    return `${node.id} · ${node.title}${content}`
  })
}

export function formatTime(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleTimeString('zh-CN', { hour12: false })
}
