import type { RenderError } from './errors.ts'
import { releaseWorkerReservation } from './worker-ledger.ts'
import { forceRemoveContainer } from './sandbox-cli.ts'
import { createSandboxDiskGuard, writableMountRoots } from './sandbox-disk.ts'
import { registerActiveSandboxContainer, releaseActiveSandboxContainer } from './sandbox-reaper.ts'
import { sendError, sendFrame, sendOutputChunk } from './worker-frames.ts'
import {
  MAX_STDERR_CHARS,
  commandFailure,
  createSpawnState,
  spawnDocker,
  terminateSpawnChild,
  type SpawnState,
} from './worker-process.ts'
import { noopOperation, type OperationContext } from './worker-operation-types.ts'
import type { ValidatedWorkerRequest } from './worker-validation.ts'
import type { ActiveOperation } from './worker-session.ts'

type CommandRequest = Extract<ValidatedWorkerRequest, { kind: 'command' }>

type CommandState = SpawnState & {
  context: OperationContext
  request: CommandRequest
  reservationId: string
  done: Promise<void>
  doneResolve: () => void
}

function createCommandState(
  context: OperationContext,
  request: CommandRequest,
  reservationId: string,
  child: SpawnState['child'],
): CommandState {
  let doneResolve: () => void = () => undefined
  const done = new Promise<void>((resolve) => {
    doneResolve = resolve
  })
  return {
    ...createSpawnState(child, false),
    context,
    request,
    reservationId,
    done,
    doneResolve,
  }
}

function onCommandStdout(state: CommandState, chunk: Buffer): void {
  if (state.settled || state.exceeded || state.cancelled) return
  state.stdoutBytes += chunk.length
  if (state.stdoutBytes > state.request.maxOutputBytes) {
    state.exceeded = true
    terminateSpawnChild(state)
    return
  }
  sendOutputChunk({
    socket: state.context.session.socket,
    requestId: state.request.requestId,
    type: 'stdout',
    chunk,
    streams: [state.child.stdout],
    onClosed: () => {
      if (state.settled || state.cancelled) return
      state.cancelled = true
      terminateSpawnChild(state)
    },
  })
}

function onCommandStderr(state: CommandState, chunk: Buffer): void {
  if (state.settled) return
  state.stderr = `${state.stderr}${chunk.toString('utf8')}`.slice(-MAX_STDERR_CHARS)
}

function attachCommandProcess(state: CommandState): void {
  const { child, request, context } = state
  state.guard = createSandboxDiskGuard({
    roots: writableMountRoots(request.mounts),
    options: {
      limitBytes: context.config.jobTempDiskBytes,
      intervalMs: context.config.diskCheckIntervalMs,
    },
    failureCode: request.failureCode,
    onExceeded: () => terminateSpawnChild(state),
  })
  state.timer = setTimeout(() => {
    state.timedOut = true
    terminateSpawnChild(state)
  }, request.timeoutMs)
  child.stdout?.on('data', (chunk: Buffer) => onCommandStdout(state, chunk))
  child.stderr?.on('data', (chunk: Buffer) => onCommandStderr(state, chunk))
  child.once('error', (error) => {
    state.spawnError = error
    if (child.pid === undefined) void finishCommand(state, null)
  })
  child.once('spawn', () => {
    if (!context.session.closed) {
      sendFrame(context.session.socket, { type: 'started', requestId: request.requestId })
    }
    state.guard?.start()
  })
  child.once('close', (code, signal) => {
    if (signal !== null) state.needsVerify = true
    void finishCommand(state, code)
  })
}

function commandHasFailure(
  state: CommandState,
  code: number | null,
  guardError: RenderError | undefined,
): boolean {
  return (
    state.spawnError !== undefined ||
    state.timedOut ||
    state.exceeded ||
    state.cancelled ||
    guardError !== undefined ||
    code !== 0
  )
}

async function sendCommandOutcome(
  state: CommandState,
  code: number | null,
  guardError: RenderError | undefined,
): Promise<void> {
  if (state.settled) return
  state.settled = true
  if (state.context.session.closed) return
  if (commandHasFailure(state, code, guardError)) {
    sendError(
      state.context.session.socket,
      state.request.requestId,
      commandFailure(state.request, state, code, guardError),
    )
  } else {
    sendFrame(state.context.session.socket, {
      type: 'result',
      requestId: state.request.requestId,
      exitCode: 0,
      stderr: state.stderr.trim(),
    })
  }
  await state.context.finishSession(state.context.session)
}

async function finishCommand(state: CommandState, code: number | null): Promise<void> {
  if (state.finishing) return
  state.finishing = true
  if (state.timer !== undefined) clearTimeout(state.timer)
  const guardError = state.guard === undefined ? undefined : await state.guard.stop().catch(() => undefined)
  await forceRemoveContainer(
    state.context.config.sandbox,
    state.request.containerName,
    state.needsVerify,
  ).catch(() => undefined)
  releaseActiveSandboxContainer(state.context.ownerScope, state.request.containerName)
  await releaseWorkerReservation(state.context.config.workRoot, state.reservationId).catch(() => undefined)
  await sendCommandOutcome(state, code, guardError)
  state.doneResolve()
}

async function failCommandSpawn(
  context: OperationContext,
  request: CommandRequest,
  reservationId: string,
  error: unknown,
): Promise<void> {
  await releaseWorkerReservation(context.config.workRoot, reservationId).catch(() => undefined)
  if (!context.session.closed) {
    sendError(context.session.socket, request.requestId, error)
    await context.finishSession(context.session)
  }
}

export function startCommandOperation(
  context: OperationContext,
  request: CommandRequest,
  reservationId: string,
): ActiveOperation {
  let child: CommandState['child']
  try {
    child = spawnDocker(context.config, request, context.ownerScope)
  } catch (error) {
    void failCommandSpawn(context, request, reservationId, error)
    return noopOperation(request.requestId)
  }
  const state = createCommandState(context, request, reservationId, child)
  registerActiveSandboxContainer(context.ownerScope, request.containerName, request.jobId)
  attachCommandProcess(state)
  return {
    requestId: request.requestId,
    writeStdin: () => undefined,
    closeStdin: () => undefined,
    cancel() {
      if (state.settled || state.finishing) return
      state.cancelled = true
      terminateSpawnChild(state)
    },
    done: state.done,
  }
}
