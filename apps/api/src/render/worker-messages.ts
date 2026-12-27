import { prepareDockerMounts } from './sandbox-mounts.ts'
import { assertHostDiskCapacity } from './sandbox-disk.ts'
import { releaseWorkerReservation, reserveWorkerSlot, type WorkerOwner } from './worker-ledger.ts'
import { decodeBase64, workerRequestError } from './worker-protocol.ts'
import {
  isWorkerProtocolLine,
  parseClientMessage,
  validateWorkerRequest,
  type ParsedClientMessage,
  type ValidatedWorkerRequest,
} from './worker-validation.ts'
import { requestIdOf, sendError } from './worker-frames.ts'
import { resourceRequest } from './worker-process.ts'
import { startCommandOperation } from './worker-command-operation.ts'
import { startStreamOperation } from './worker-stream-operation.ts'
import type { WorkerReaper } from './worker-reaper.ts'
import type { RenderWorkerConfig } from './worker-config.ts'
import type { ActiveOperation, Session } from './worker-session.ts'

export type MessageRuntime = {
  readonly config: RenderWorkerConfig
  readonly owner: WorkerOwner
  readonly ownerScope: string
  readonly realWorkRoot: string
  readonly realStateDir: string
  readonly reaper: WorkerReaper
  finishSession(session: Session): Promise<void>
  trackOperation(operation: ActiveOperation): void
}

type PrepareResult = { ok: true; reservationId: string } | { ok: false; error: unknown }

async function failSessionRequest(
  runtime: MessageRuntime,
  session: Session,
  requestId: string,
  error: unknown,
): Promise<void> {
  if (session.closed) return
  sendError(session.socket, requestId, error)
  await runtime.finishSession(session)
}

async function reserveAndPrepare(
  runtime: MessageRuntime,
  validated: ValidatedWorkerRequest,
): Promise<PrepareResult> {
  let outcome
  try {
    outcome = await reserveWorkerSlot(
      runtime.config.workRoot,
      runtime.config.limits,
      resourceRequest(runtime.owner, validated, runtime.config),
    )
  } catch (error) {
    return { ok: false, error }
  }
  if (!outcome.reserved) {
    runtime.reaper.reapStale(outcome.sweep, validated)
    return { ok: false, error: outcome.error }
  }
  const reservationId = outcome.reservationId
  runtime.reaper.reapStale(outcome.sweep, validated)
  try {
    await prepareDockerMounts(validated.mounts, {
      uid: runtime.config.sandbox.uid,
      gid: runtime.config.sandbox.gid,
    })
    await assertHostDiskCapacity(validated.mounts, {
      limitBytes: runtime.config.jobTempDiskBytes,
    })
  } catch (error) {
    await releaseWorkerReservation(runtime.config.workRoot, reservationId).catch(() => undefined)
    return { ok: false, error }
  }
  return { ok: true, reservationId }
}

function startOperation(
  runtime: MessageRuntime,
  session: Session,
  validated: ValidatedWorkerRequest,
  reservationId: string,
): ActiveOperation {
  const context = {
    config: runtime.config,
    ownerScope: runtime.ownerScope,
    session,
    finishSession: (target: Session) => runtime.finishSession(target),
  }
  return validated.kind === 'command'
    ? startCommandOperation(context, validated, reservationId)
    : startStreamOperation(context, validated, reservationId)
}

function pendingCancelled(session: Session, requestId: string): boolean {
  return session.cancelPending && session.pendingRequestId === requestId
}

async function finishCancelled(runtime: MessageRuntime, session: Session, requestId: string): Promise<void> {
  await failSessionRequest(
    runtime,
    session,
    requestId,
    workerRequestError('WORKER_CANCELLED', '渲染工作进程已取消任务'),
  )
}

async function handleRequest(runtime: MessageRuntime, session: Session, raw: unknown): Promise<void> {
  const fallbackId = requestIdOf(raw)
  let validated: ValidatedWorkerRequest
  try {
    validated = await validateWorkerRequest(raw, runtime.config, runtime.realWorkRoot, runtime.realStateDir)
  } catch (error) {
    await failSessionRequest(runtime, session, fallbackId, error)
    return
  }
  if (pendingCancelled(session, validated.requestId)) {
    await finishCancelled(runtime, session, validated.requestId)
    return
  }
  const prepared = await reserveAndPrepare(runtime, validated)
  if (pendingCancelled(session, validated.requestId)) {
    if (prepared.ok) {
      await releaseWorkerReservation(runtime.config.workRoot, prepared.reservationId).catch(() => undefined)
    }
    await finishCancelled(runtime, session, validated.requestId)
    return
  }
  if (!prepared.ok) {
    await failSessionRequest(runtime, session, validated.requestId, prepared.error)
    return
  }
  const operation = startOperation(runtime, session, validated, prepared.reservationId)
  runtime.trackOperation(operation)
  session.operation = operation
  if (session.closed) operation.cancel()
}

function handleControlMessage(
  session: Session,
  message: Exclude<ParsedClientMessage, { kind: 'request' }>,
): void {
  const operation = session.operation
  if (
    operation === undefined &&
    message.kind === 'cancel' &&
    session.busy &&
    session.pendingRequestId === message.requestId
  ) {
    session.cancelPending = true
    return
  }
  if (operation === undefined || operation.requestId !== message.requestId) {
    sendError(session.socket, message.requestId, workerRequestError('WORKER_REQUEST:unknown-id'))
    return
  }
  if (message.kind === 'cancel') {
    operation.cancel()
    return
  }
  if (message.kind === 'close-stdin') {
    operation.closeStdin()
    return
  }
  try {
    operation.writeStdin(decodeBase64(message.data, 'WORKER_REQUEST:stdin'))
  } catch (error) {
    sendError(session.socket, message.requestId, error)
    operation.cancel()
  }
}

function handleMessage(runtime: MessageRuntime, session: Session, message: ParsedClientMessage): void {
  if (message.kind !== 'request') {
    handleControlMessage(session, message)
    return
  }
  if (session.busy) {
    sendError(session.socket, requestIdOf(message.request), workerRequestError('WORKER_REQUEST:concurrent'))
    return
  }
  session.busy = true
  session.pendingRequestId = requestIdOf(message.request)
  session.cancelPending = false
  void handleRequest(runtime, session, message.request).catch((error: unknown) => {
    if (session.closed) return
    sendError(session.socket, requestIdOf(message.request), error)
    void runtime.finishSession(session)
  })
}

export function handleWorkerLine(runtime: MessageRuntime, session: Session, text: string): void {
  if (!isWorkerProtocolLine(text)) {
    sendError(session.socket, '00000000', workerRequestError('WORKER_PROTOCOL:line-too-large'))
    void runtime.finishSession(session)
    return
  }
  let raw: unknown
  try {
    raw = JSON.parse(text) as unknown
  } catch {
    raw = undefined
  }
  let message: ParsedClientMessage
  try {
    message = parseClientMessage(text)
  } catch (error) {
    sendError(session.socket, requestIdOf(raw), error)
    void runtime.finishSession(session)
    return
  }
  handleMessage(runtime, session, message)
}
