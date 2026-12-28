import { dialogTools, planDialog } from './dialog-tools.js'
import { generationQueries } from './generation-query-tools.js'
import { createToolContext, planToolCalls } from './execute.js'
import type { CanvasDocument, CanvasProject } from '../canvas/index.js'
import { grantedToolDefinitions } from './catalog.js'
import { AssistantError, assistantFail } from './errors.js'
import type { AssistantGrantRecord, AssistantToolCall } from './types.js'

export type TurnScope =
  | { mode: 'read' | 'edit' | 'selected' | 'all' }
  | { mode: 'deleteNode' | 'deleteEdge'; id: string }

export type TurnBoundary = { turnScope: TurnScope; selectedNodeIds: readonly string[] }

const writes: Record<TurnScope['mode'], readonly string[]> = {
  read: [],
  edit: [
    'set_agent_state',
    'create_primary_script_node',
    'create_group',
    'create_text_node',
    'update_text_node',
    'update_node',
    'create_connection',
  ],
  selected: ['arrange_nodes'],
  all: ['arrange_nodes'],
  deleteNode: ['delete_node'],
  deleteEdge: ['delete_connection'],
}

export function turnTools(grant: AssistantGrantRecord | null, scope: TurnScope) {
  const permitted = writes[scope.mode]
  const allowed = grant?.allowedTools ?? []
  const tools = [
    ...grantedToolDefinitions(allowed, true),
    ...dialogTools(allowed),
    ...generationQueries(allowed),
  ].filter((tool) => tool.kind === 'read' || permitted.includes(tool.name))
  if (scope.mode !== 'read' && !tools.some((tool) => tool.kind === 'write'))
    return assistantFail('ASSISTANT_TOOL_UNAUTHORIZED', '当前授权不包含本轮所需的写入工具')
  return tools.map(({ name, description, parameters }) => ({ name, description, parameters }))
}

function denied(): never {
  return assistantFail('ASSISTANT_TARGET_FORBIDDEN', '目标超出本轮允许的操作范围')
}

export function checkTurnTarget(
  document: CanvasDocument,
  grant: AssistantGrantRecord | null,
  scope: TurnScope,
) {
  if (!('id' in scope)) return
  const allowed = new Set(grant?.allowedNodeIds)
  if (scope.mode === 'deleteNode') {
    if (!allowed.has(scope.id) || !document.nodes.some((node) => node.id === scope.id)) denied()
    return
  }
  const edge = document.edges.find((item) => item.id === scope.id)
  if (!edge || !allowed.has(edge.fromNodeId) || !allowed.has(edge.toNodeId)) denied()
}

function checkDeletion(scope: TurnScope, call: AssistantToolCall) {
  if (scope.mode === 'deleteNode' && call.name === 'delete_node' && call.arguments.nodeId !== scope.id)
    denyCall(call.name)
  if (
    scope.mode === 'deleteEdge' &&
    call.name === 'delete_connection' &&
    call.arguments.connectionId !== scope.id
  )
    denyCall(call.name)
}

function denyCall(tool: string): never {
  const error = new AssistantError('ASSISTANT_TARGET_FORBIDDEN', '操作目标超出本轮范围')
  error.toolName = tool
  throw error
}

export function planTurn(
  turn: {
    canvas: CanvasProject
    grant: AssistantGrantRecord | null
    tools: ReturnType<typeof turnTools>
    boundary: TurnBoundary
  },
  calls: readonly AssistantToolCall[],
) {
  const {
    canvas,
    grant,
    boundary: { turnScope, selectedNodeIds },
  } = turn
  const beforeDocument = structuredClone(canvas.document)
  const context = createToolContext({
    document: canvas.document,
    canvasId: canvas.id,
    version: canvas.version,
    allowedTools: turn.tools.map((tool) => tool.name),
    allowedNodeIds: grant?.allowedNodeIds ?? [],
  })
  for (const call of calls) checkDeletion(turnScope, call)
  const selection = turnScope.mode === 'selected' ? selectedNodeIds : undefined
  const dialog = planDialog(calls, turn.tools, grant, canvas.document)
  if (dialog) context.toolResults.push(dialog.entry)
  else
    planToolCalls(context, calls, selection, { selectedNodeIds, canSuggestTitle: turnScope.mode === 'edit' })
  // The planner includes group members moved indirectly in the actual targets.
  if (selection && context.operations.some((op) => op.targetIds.some((id) => !selection.includes(id))))
    denyCall('arrange_nodes')
  return {
    ...(dialog ? { extras: dialog.extras } : {}),
    operations: context.operations,
    results: context.toolResults,
    afterDocument: context.document,
    beforeDocument,
  }
}

export function turnGuidance(scope: TurnScope) {
  switch (scope.mode) {
    case 'read':
      return '本轮只读。可按授权查阅并回答，不得提出画布变更。'
    case 'edit':
      return '本轮可按要求创建或更新节点、创建连线，不得删除或自动重排。只引用真实节点 ID，新节点确认应用后才能另行连接。'
    case 'selected':
      return '本轮仅可整理 selectedNodeIds 中的节点。省略 nodeIds 即按本轮选区顺序整理，显式列表最多 100 个，不得扩展到其他节点或改动内容与连线。'
    case 'all':
      return '本轮可整理授权画布，省略 nodeIds 整理授权内顶层节点。不要因引用节点而缩小全图请求。不得改动内容与连线。'
    case 'deleteNode':
      return '本轮仅可在用户明确要求时删除节点 ' + scope.id + '。说明关联连线清理和分组成员影响。'
    case 'deleteEdge':
      return '本轮仅可在用户明确要求时删除连线 ' + scope.id + '，保留两端节点。'
  }
}
