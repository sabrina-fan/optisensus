import { runAdapter } from '../adapter.mts'
import type { AssistantToolCall } from '../../../apps/api/src/canvas-assistant/types.ts'
const { createEmptyCanvasDocument } = await import('../../../apps/api/src/canvas/index.ts')
const { AssistantError, createToolContext, planToolCalls } =
  await import('../../../apps/api/src/canvas-assistant/index.ts')

type Input = { allowedTools: string[]; allowedNodeIds: string[]; calls: AssistantToolCall[] }
await runAdapter(({ allowedTools, allowedNodeIds, calls }: Input) => {
  const document = createEmptyCanvasDocument()
  document.nodes = ['甲', '乙'].map((title, i) => ({
    id: i === 0 ? 'a' : 'b',
    title,
    type: 'text',
    position: { x: i * 400, y: 0 },
    width: 320,
    height: 200,
    ports: [
      { id: 'in', direction: 'input', mediaType: 'text' },
      { id: 'out', direction: 'output', mediaType: 'text' },
    ],
    metadata: { content: title },
  }))
  const context = createToolContext({ document, canvasId: 'demo', version: 1, allowedTools, allowedNodeIds })
  let error = null
  try {
    planToolCalls(context, calls)
  } catch (cause) {
    if (
      !(cause instanceof AssistantError) ||
      !['ASSISTANT_TOOL_UNAUTHORIZED', 'ASSISTANT_TARGET_FORBIDDEN', 'ASSISTANT_ILLEGAL_STRUCTURE'].includes(
        cause.code,
      )
    )
      throw cause
    error = cause.code
  }
  return {
    error,
    titles: context.document.nodes.map((node) => node.title),
    targets: context.operations.map((op) => op.targetIds),
    results: context.toolResults.length,
  }
})
