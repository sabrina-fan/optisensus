import { assistantFail } from './errors.js'

export type HistoryMessage = Record<string, unknown>
export type CompleteTurn = readonly HistoryMessage[]
export const maxCanvasChatTextBytes = 128 * 1024
const maxInputBytes = 32 * 1024
const maxBodyBytes = 64 * 1024
const requestEnvelopeReserve = 8 * 1024

function encoded(value: string) {
  return Buffer.byteLength(JSON.stringify(value), 'utf8') - 2
}

function stringBytes(value: unknown): number {
  return typeof value === 'string' ? encoded(value) : 0
}

function toolCallBytes(raw: unknown): number {
  if (!raw || typeof raw !== 'object') return 0
  const call = raw as Record<string, unknown>
  let bytes = stringBytes(call.id) + stringBytes(call.name)
  try {
    bytes += encoded(JSON.stringify(call.arguments))
  } catch {
    // Invalid output is rejected by the prompt/output layer and by the platform.
  }
  return bytes
}

function toolCallBytesOf(row: HistoryMessage): number {
  if (row.role !== 'assistant' || !Array.isArray(row.toolCalls)) return 0
  return (row.toolCalls as unknown[]).reduce<number>((total, raw) => total + toolCallBytes(raw), 0)
}

function toolResultBytes(row: HistoryMessage): number {
  if (row.role !== 'tool' || typeof row.toolCallId !== 'string' || typeof row.name !== 'string') return 0
  return encoded(row.toolCallId) + encoded(row.name)
}

function messageTextBytes(row: HistoryMessage): number {
  return stringBytes(row.content) + toolResultBytes(row) + toolCallBytesOf(row)
}

export function instructedSystem(content: string, instruction: string) {
  return instruction ? instruction + '\n\n' + content : content
}

// 历史工具回执不授予当前轮的执行权限。预检与实际请求共用同一组对话字段。
export function dialogueFields(
  messages: readonly HistoryMessage[],
  tools: unknown,
  historyRange?: { start: number; end: number },
) {
  const hasNativeHistory =
    tools === undefined &&
    historyRange &&
    messages.slice(historyRange.start, historyRange.end).some((row) => row.role === 'tool')
  return {
    ...(tools === undefined ? {} : { tools }),
    ...(historyRange === undefined ? {} : { historyRange }),
    ...(hasNativeHistory ? { toolHistory: 'native' } : {}),
    messages,
  }
}

export function fitsCanvasContext(
  messages: readonly HistoryMessage[],
  options: {
    tools?: unknown
    responseFormat?: unknown
    historyRange?: { start: number; end: number }
    parameters?: Record<string, unknown>
  } = {},
) {
  let text = 0
  for (const row of messages) text += messageTextBytes(row)
  if (text > maxCanvasChatTextBytes) return false
  const input: Record<string, unknown> = {
    ...dialogueFields(messages, options.tools, options.historyRange),
    ...(options.responseFormat ? { responseFormat: options.responseFormat } : {}),
  }
  const inputBytes = Buffer.byteLength(JSON.stringify(input), 'utf8')
  if (inputBytes > maxInputBytes + text) return false
  const parameterBytes = Buffer.byteLength(JSON.stringify(options.parameters ?? {}), 'utf8')
  return inputBytes + parameterBytes + requestEnvelopeReserve <= maxBodyBytes + text
}

export function assertCanvasContext(
  messages: readonly HistoryMessage[],
  options: Parameters<typeof fitsCanvasContext>[1],
) {
  if (!fitsCanvasContext(messages, options)) {
    return assistantFail(
      'INVALID_ASSISTANT_INPUT',
      '当前输入连同系统指令、工具和历史记录超过单次请求容量，请精简当前内容或工具结果后重试。',
    )
  }
}
