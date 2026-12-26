import type { Socket } from 'node:net'

export type ActiveOperation = {
  readonly requestId: string
  writeStdin(data: Buffer): void
  closeStdin(): void
  cancel(): void
  readonly done: Promise<void>
}

export type Session = {
  readonly socket: Socket
  buffer: Buffer
  busy: boolean
  closed: boolean
  operation: ActiveOperation | undefined
  pendingRequestId: string | undefined
  cancelPending: boolean
}

const MAX_SESSION_BUFFER_BYTES = 1024 * 1024

export function createSession(socket: Socket): Session {
  return {
    socket,
    buffer: Buffer.alloc(0),
    busy: false,
    closed: false,
    operation: undefined,
    pendingRequestId: undefined,
    cancelPending: false,
  }
}

export type SessionHandlers = {
  onLine(session: Session, line: string): void
  onLineTooLarge(session: Session): void
  onClose(session: Session): void
}

export function attachSessionConnection(session: Session, handlers: SessionHandlers): void {
  const { socket } = session
  socket.on('data', (chunk: Buffer) => {
    if (session.closed) return
    session.buffer = session.buffer.length === 0 ? chunk : Buffer.concat([session.buffer, chunk])
    for (;;) {
      const newline = session.buffer.indexOf(0x0a)
      if (newline === -1) {
        if (session.buffer.length > MAX_SESSION_BUFFER_BYTES) handlers.onLineTooLarge(session)
        return
      }
      const line = session.buffer.subarray(0, newline).toString('utf8')
      session.buffer = session.buffer.subarray(newline + 1)
      if (line.length > 0) handlers.onLine(session, line)
      if (session.closed) return
    }
  })
  socket.on('error', () => undefined)
  socket.on('close', () => {
    session.closed = true
    handlers.onClose(session)
    session.operation?.cancel()
  })
}
