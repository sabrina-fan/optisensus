import type { RenderWorkerConfig } from './worker-config.ts'
import type { ActiveOperation, Session } from './worker-session.ts'

export type OperationContext = {
  readonly config: RenderWorkerConfig
  readonly ownerScope: string
  readonly session: Session
  finishSession(session: Session): Promise<void>
}

export function noopOperation(requestId: string): ActiveOperation {
  return {
    requestId,
    writeStdin: () => undefined,
    closeStdin: () => undefined,
    cancel: () => undefined,
    done: Promise.resolve(),
  }
}
