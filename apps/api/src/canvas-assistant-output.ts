import { isDeepStrictEqual } from 'node:util'
import type { ToolMode } from './canvas-assistant/tool-mode.js'
import { isJsonValue } from './mp-005-contract.js'
import type { CanvasNode } from './canvas/index.js'
import type { AssistantToolCall } from './canvas-assistant/index.js'

export type ParsedOutput = { text: string; toolCalls: AssistantToolCall[] }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validCallText(value: unknown): value is string {
  return typeof value === 'string' && value.length >= 1 && value.length <= 128
}

function parseToolCall(value: unknown): AssistantToolCall | undefined {
  if (!isRecord(value)) return undefined
  if (Object.keys(value).some((key) => key !== 'id' && key !== 'name' && key !== 'arguments')) {
    return undefined
  }
  if (!validCallText(value.id) || !validCallText(value.name)) return undefined
  if (!isRecord(value.arguments) || !isJsonValue(value.arguments)) return undefined
  return { id: value.id, name: value.name, arguments: value.arguments }
}

function invocationText(output: Record<string, unknown>) {
  if (Array.isArray(output.toolCalls) && output.toolCalls.length > 0) return output.text ?? ''
  return output.text
}

export function parseInvocationOutput(output: unknown): ParsedOutput | undefined {
  if (!isRecord(output)) return undefined
  const text = invocationText(output)
  if (typeof text !== 'string' || text.length > 20_000) return undefined
  if (output.toolCalls === undefined) return { text, toolCalls: [] }
  if (!Array.isArray(output.toolCalls) || output.toolCalls.length > 16) return undefined
  const toolCalls: AssistantToolCall[] = []
  for (const raw of output.toolCalls) {
    const parsed = parseToolCall(raw)
    if (!parsed) return undefined
    toolCalls.push(parsed)
  }
  return { text, toolCalls }
}

// 仅接受完整的 JSON 信封，不从示例、代码块或正文中提取工具。
function actionCall(item: unknown, id: string) {
  if (!isRecord(item)) return undefined
  const { tool, name, ...fields } = item
  if (tool !== undefined && name !== undefined) return undefined
  return parseToolCall({ id, ...fields, name: tool ?? name })
}

function decodeStep(
  output: unknown,
  step: number,
  hasTools: boolean,
  nodes: CanvasNode[],
): ParsedOutput | undefined {
  const native = parseInvocationOutput(output)
  if (!native || native.toolCalls.length || !hasTools) return native
  const text = native.text.trim()
  if (text === '__CANVAS_AGENT_JSON_FALLBACK__') return undefined
  if (!text.startsWith('{')) return native
  let payload: unknown
  try {
    payload = JSON.parse(text)
  } catch {
    return /"actions"\s*:/u.test(text) ? undefined : native
  }
  if (!isRecord(payload) || !Object.hasOwn(payload, 'actions')) return native
  return parseActions(payload, step, nodes)
}

// 旧 API 由画布放置文本，未提供坐标时只以可读节点为参照。
function textPlacement(nodes: CanvasNode[]) {
  let rightmost: CanvasNode | undefined
  for (const node of nodes) {
    if (node.metadata.groupId || ['group', 'config', 'director'].includes(node.type)) continue
    if (!rightmost || node.position.x + node.width > rightmost.position.x + rightmost.width) rightmost = node
  }
  let x = rightmost ? rightmost.position.x + rightmost.width + 96 : 0
  const y = rightmost?.position.y ?? 0
  return (call: AssistantToolCall) => {
    if (call.name !== 'create_text_node' || Object.hasOwn(call.arguments, 'position')) return call
    const position = { x, y }
    x += (typeof call.arguments.width === 'number' ? call.arguments.width : 340) + 96
    return { ...call, arguments: { ...call.arguments, position } }
  }
}

function parseActions(
  payload: Record<string, unknown>,
  step: number,
  nodes: CanvasNode[],
): ParsedOutput | undefined {
  if (Object.keys(payload).some((key) => key !== 'actions' && key !== 'reply')) return undefined
  if (!Array.isArray(payload.actions) || payload.actions.length > 12) return undefined
  const text = payload.reply ?? ''
  if (typeof text !== 'string') return undefined
  const toolCalls: AssistantToolCall[] = []
  for (const item of payload.actions) {
    const call = actionCall(item, 'json-' + step + '-' + toolCalls.length)
    if (!call) return undefined
    toolCalls.push(call)
  }
  return { text: text.trim(), toolCalls: toolCalls.map(textPlacement(nodes)) }
}

function validCompatibilityActions(value: Record<string, unknown>) {
  if (typeof value.reply !== 'string' || !Array.isArray(value.actions)) return false
  for (const item of value.actions) {
    if (
      !isRecord(item) ||
      Object.keys(item).length !== 2 ||
      typeof item.tool !== 'string' ||
      !isRecord(item.arguments)
    )
      return false
  }
  return true
}

function compatibilityMessage(output: unknown) {
  const parsed = parseInvocationOutput(output)
  if (!parsed || !isRecord(output) || parsed.toolCalls.length) return undefined
  const text = parsed.text.trim()
  if (!text || text === '__CANVAS_AGENT_JSON_FALLBACK__') return undefined
  return { parsed, text, output }
}

function compatibilityStep(output: unknown, step: number, nodes: CanvasNode[], mode: ToolMode) {
  const message = compatibilityMessage(output)
  if (!message) return undefined
  const { parsed, text } = message
  const structured = mode === 'structured-json'
  const plain = structured ? undefined : parsed
  if (!text.startsWith('{')) return plain
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return undefined
  }
  if (!isRecord(value) || !Object.hasOwn(value, 'actions')) return plain
  if (structured && !isDeepStrictEqual(value, message.output.structured)) return undefined
  return validCompatibilityActions(value) ? parseActions(value, step, nodes) : undefined
}

export function parseAssistantStep(
  output: unknown,
  step: number,
  hasTools: boolean,
  nodes: CanvasNode[],
  mode: ToolMode = 'native',
) {
  if (mode !== 'native' && hasTools) return compatibilityStep(output, step, nodes, mode)
  const parsed = decodeStep(output, step, hasTools, nodes)
  if (!parsed) return undefined
  const ids = new Set(parsed.toolCalls.map((call) => call.id))
  return ids.size === parsed.toolCalls.length ? parsed : undefined
}
