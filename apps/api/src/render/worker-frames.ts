import type { Socket } from 'node:net'
import { encodeBase64, serializeWorkerError, type WorkerServerMessage } from './worker-protocol.ts'

const MAX_STREAM_CHUNK_BYTES = 32 * 1024

export function sendFrame(socket: Socket, frame: WorkerServerMessage): boolean {
  if (socket.destroyed || !socket.writable) return false
  try {
    return socket.write(`${JSON.stringify(frame)}\n`)
  } catch {
    return false
  }
}

export function sendError(socket: Socket, requestId: string, error: unknown): void {
  sendFrame(socket, {
    type: 'error',
    requestId,
    error: serializeWorkerError(error),
  })
}

function writable(socket: Socket): boolean {
  return !socket.destroyed && socket.writable
}

function writeRawChunk(socket: Socket, type: 'stdout' | 'stderr', requestId: string, part: Buffer): boolean {
  try {
    return socket.write(
      `${JSON.stringify({ type, requestId, data: encodeBase64(part) } as WorkerServerMessage)}\n`,
    )
  } catch {
    return false
  }
}

export type OutputChunkInput = {
  socket: Socket
  requestId: string
  type: 'stdout' | 'stderr'
  chunk: Buffer
  streams: ReadonlyArray<NodeJS.ReadableStream | null | undefined>
  onClosed: () => void
}

function pauseStreams(streams: OutputChunkInput['streams']): void {
  for (const stream of streams) stream?.pause()
}

function resumeStreams(streams: OutputChunkInput['streams']): void {
  for (const stream of streams) stream?.resume()
}

export function sendOutputChunk(input: OutputChunkInput): void {
  const { socket, chunk } = input
  const pump = (offset: number): boolean => {
    let cursor = offset
    while (cursor < chunk.length) {
      if (!writable(socket)) {
        input.onClosed()
        return false
      }
      const part = chunk.subarray(cursor, Math.min(chunk.length, cursor + MAX_STREAM_CHUNK_BYTES))
      cursor += part.length
      const ok = writeRawChunk(socket, input.type, input.requestId, part)
      if (!ok) {
        if (!writable(socket)) {
          input.onClosed()
          return false
        }
        pauseStreams(input.streams)
        socket.once('drain', () => {
          if (!writable(socket)) {
            input.onClosed()
            return
          }
          if (pump(cursor)) resumeStreams(input.streams)
        })
        return false
      }
    }
    return true
  }
  pump(0)
}

export function endSocket(socket: Socket): void {
  if (socket.destroyed) return
  try {
    socket.end()
  } catch {
    socket.destroy()
  }
}

export function requestIdOf(raw: unknown): string {
  if (typeof raw !== 'object' || raw === null) return '00000000'
  const value = (raw as { requestId?: unknown }).requestId
  return typeof value === 'string' && /^[0-9a-f]{8,64}$/u.test(value) ? value : '00000000'
}
