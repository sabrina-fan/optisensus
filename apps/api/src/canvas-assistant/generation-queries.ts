import { generationTask } from './generation-task.js'
import type { QueryDependencies } from './generation-query-deps.js'
import type {
  AssistantToolCall,
  AssistantScope,
  AssistantGrantRecord,
  AssistantToolContext,
} from './types.js'
import type { CanvasProject } from '../canvas/index.js'
import { generationConfig } from './generation-config.js'
import { assistantFail } from './errors.js'
import { parseDeleteNodeArgs as parseNodeId } from './args.js'
import { taskQueries } from './generation-query-tools.js'

type Turn = {
  scope: AssistantScope
  tools: readonly { name: string }[]
  canvas: CanvasProject
  grant: AssistantGrantRecord | null
}

function target(turn: Turn, args: Record<string, unknown>) {
  const { nodeId } = parseNodeId(args)
  const node = turn.canvas.document.nodes.find((n) => n.id === nodeId)
  if (!node || !turn.grant?.allowedNodeIds.includes(nodeId))
    return assistantFail('ASSISTANT_TARGET_FORBIDDEN', '目标不在授权范围')
  if (!['image', 'panorama', 'video', 'audio'].includes(node.type))
    return assistantFail('ASSISTANT_ILLEGAL_STRUCTURE', '目标不是媒体节点')
  return node
}
function invalid(): never {
  return assistantFail('ASSISTANT_TOOL_ARGUMENTS_INVALID', '生成查询参数不合法')
}
export async function queryResults(deps: QueryDependencies, turn: Turn, calls: readonly AssistantToolCall[]) {
  if (calls.length > 16) return invalid()
  let config: Awaited<ReturnType<typeof generationConfig>> | undefined
  const results: AssistantToolContext['toolResults'] = []
  for (const call of calls) {
    if (!turn.tools.some((t) => t.name === call.name))
      return assistantFail('ASSISTANT_TOOL_UNAUTHORIZED', '未授权查询')
    const entry = { name: call.name, callId: call.id, kind: 'read' as const }
    if (taskQueries.includes(call.name)) {
      const node = target(turn, call.arguments)
      results.push({ ...entry, result: await generationTask(deps, turn.scope, node) })
    } else {
      if (Object.keys(call.arguments).length) return invalid()
      config ??= await generationConfig(deps.gateway, turn.scope)
      results.push({ ...entry, result: config })
    }
  }
  return results
}
