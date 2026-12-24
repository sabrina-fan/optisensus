import { MP005_CONTRACT, isRecord } from './mp-005-contract.js'
import { parseInvocationView, type ModelInvocationView } from './mp-005-views.js'

export type ModelPlatformStreamEvent =
  | {
      readonly type: 'chunk'
      readonly invocationId: string
      readonly index: number
      readonly delta: string
    }
  | {
      readonly type: 'completed'
      readonly replayed: boolean
      readonly invocation: ModelInvocationView
    }
  | {
      readonly type: 'error'
      readonly code: string
      readonly retryable: boolean
    }

export type ModelInvocationStreamEvent =
  | {
      readonly type: 'chunk'
      readonly invocationId: string
      readonly index: number
      readonly delta: string
    }
  | {
      readonly type: 'completed'
      readonly replayed: boolean
      readonly invocation: ModelInvocationView
    }
  | {
      readonly type: 'error'
      readonly code: string
      readonly message: string
    }

export type ModelInvocationStream = {
  readonly events: AsyncGenerator<ModelInvocationStreamEvent>
  readonly abort: () => void
}

export class ModelStreamProtocolError extends Error {
  override readonly name = 'ModelStreamProtocolError'
}

type SseFrame = { readonly event: string; readonly data: string }

const MAX_FRAMES = 4096

function protocolError(): never {
  throw new ModelStreamProtocolError('MODEL_STREAM_FRAME_INVALID')
}

function parseSseFrame(raw: string): SseFrame | undefined {
  let event = ''
  const data: string[] = []
  for (const line of raw.split('\n')) {
    if (line.length === 0 || line.startsWith(':')) continue
    const colon = line.indexOf(':')
    const field = colon === -1 ? line : line.slice(0, colon)
    const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /u, '')
    if (field === 'event') event = value
    if (field === 'data') data.push(value)
  }
  if (event.length === 0 && data.length === 0) return undefined
  return { event, data: data.join('\n') }
}

function takeSseFrames(state: { buffer: string }): SseFrame[] {
  const frames: SseFrame[] = []
  let boundary = state.buffer.indexOf('\n\n')
  while (boundary !== -1) {
    const frame = parseSseFrame(state.buffer.slice(0, boundary))
    state.buffer = state.buffer.slice(boundary + 2)
    if (frame !== undefined) frames.push(frame)
    boundary = state.buffer.indexOf('\n\n')
  }
  return frames
}

async function* readSseFrames(body: ReadableStream<Uint8Array>): AsyncGenerator<SseFrame> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  const state = { buffer: '' }
  let count = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      state.buffer += decoder.decode(value, { stream: true }).replace(/\r\n/gu, '\n')
      for (const frame of takeSseFrames(state)) {
        count += 1
        if (count > MAX_FRAMES) protocolError()
        yield frame
      }
    }
    state.buffer += decoder.decode()
    const tail = parseSseFrame(state.buffer)
    if (tail !== undefined) {
      if (count >= MAX_FRAMES) protocolError()
      yield tail
    }
  } finally {
    reader.releaseLock()
  }
}

function parseJsonData(data: string): Record<string, unknown> {
  let parsed: unknown
  try {
    parsed = JSON.parse(data)
  } catch {
    return protocolError()
  }
  if (!isRecord(parsed) || parsed.contractVersion !== MP005_CONTRACT.version) return protocolError()
  if (typeof parsed.traceId !== 'string' || parsed.traceId.length === 0 || parsed.traceId.length > 128) {
    return protocolError()
  }
  return parsed
}

function parseChunkEvent(record: Record<string, unknown>): ModelPlatformStreamEvent {
  const { invocationId, index, delta } = record
  if (typeof invocationId !== 'string' || invocationId.length === 0 || invocationId.length > 128) {
    return protocolError()
  }
  if (typeof index !== 'number' || !Number.isSafeInteger(index) || index < 0) return protocolError()
  if (typeof delta !== 'string' || delta.length === 0 || delta.length > 65536) return protocolError()
  return { type: 'chunk', invocationId, index, delta }
}

function parseCompletedEvent(record: Record<string, unknown>): ModelPlatformStreamEvent {
  if (typeof record.replayed !== 'boolean') return protocolError()
  const invocation = parseInvocationView(record.invocation)
  if (invocation === undefined) return protocolError()
  return { type: 'completed', replayed: record.replayed, invocation }
}

function parseErrorEvent(record: Record<string, unknown>): ModelPlatformStreamEvent {
  const { code, message, retryable } = record
  if (typeof code !== 'string' || code.length === 0 || code.length > 128) return protocolError()
  if (typeof message !== 'string' || message.length === 0 || message.length > 128) {
    return protocolError()
  }
  if (typeof retryable !== 'boolean') return protocolError()
  return { type: 'error', code, retryable }
}

function parsePlatformStreamFrame(frame: SseFrame): ModelPlatformStreamEvent {
  const record = parseJsonData(frame.data)
  if (frame.event === 'chunk') return parseChunkEvent(record)
  if (frame.event === 'completed') return parseCompletedEvent(record)
  if (frame.event === 'error') return parseErrorEvent(record)
  return protocolError()
}

export async function* readPlatformModelStream(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<ModelPlatformStreamEvent> {
  for await (const frame of readSseFrames(body)) {
    yield parsePlatformStreamFrame(frame)
  }
}
