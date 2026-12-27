import type { RenderError } from './errors.ts'
import { releaseWorkerReservation } from './worker-ledger.ts'
import { forceRemoveContainer } from './sandbox-cli.ts'
import { createSandboxDiskGuard, writableMountRoots } from './sandbox-disk.ts'
import { registerActiveSandboxContainer, releaseActiveSandboxContainer } from './sandbox-reaper.ts'
import { sendError, sendFrame, sendOutputChunk } from './worker-frames.ts'
import {
  MAX_STDERR_CHARS,
  createSpawnState,
  spawnDocker,
  streamFailure,
  terminateSpawnChild,
  type SpawnState,
} from './worker-process.ts'
import { noopOperation, type OperationContext } from './worker-operation-types.ts'
import type { ValidatedWorkerRequest } from './worker-validation.ts'
import type { ActiveOperation } from './worker-session.ts'

type StreamRequest = Extract<ValidatedWorkerRequest, { kind: 'stream' }>

type StreamState = SpawnState & {
  context: OperationContext
  request: StreamRequest
  reservationId: string
  done: Promise<void>
  doneResolve: () => void
}

function createStreamState(
  context: OperationContext,
  request: StreamRequest,
  reservationId: string,
  child: StreamState['child'],
): StreamState {
  let doneResolve: () => void = () => undefined
  const done = new Promise<void>((resolve) => {
    doneResolve = resolve
  })
  return {
    ...createSpawnState(child, true),
    context,
    request,
    reservationId,
    done,
    doneResolve,
  }
}

function onStreamOutputClosed(state: StreamState): void {
  if (state.settled || state.cancelled) return
  state.cancelled = true
  terminateSpawnChild(state)
}

function onStreamStdout(state: StreamState, chunk: Buffer): void {
  if (state.settled || state.cancelled) return
  state.stdoutBytes += chunk.length
  if (state.stdoutBytes > state.context.config.maxOutputBytes) {
    state.exceeded = true
    terminateSpawnChild(state)
    return
  }
  sendOutputChunk({
    socket: state.context.session.socket,
    requestId: state.request.requestId,
    type: 'stdout',
    chunk,
    streams: [state.child.stdout, state.child.stderr],
    onClosed: () => onStreamOutputClosed(state),
  })
}

function onStreamStderr(state: StreamState, chunk: Buffer): void {
  if (state.settled || state.cancelled) return
  state.stderr = `${state.stderr}${chunk.toString('utf8')}`.slice(-MAX_STDERR_CHARS)
  sendOutputChunk({
    socket: state.context.session.socket,
    requestId: state.request.requestId,
    type: 'stderr',
    chunk,
    streams: [state.child.stdout, state.child.stderr],
    onClosed: () => onStreamOutputClosed(state),
  })
}

function attachStreamProcess(state: StreamState): void {
  const { child, request, context } = state
  child.stdin?.on('error', () => undefined)
  state.guard = createSandboxDiskGuard({
    roots: writableMountRoots(request.mounts),
    options: {
      limitBytes: context.config.jobTempDiskBytes,
      intervalMs: context.config.diskCheckIntervalMs,
    },
    onExceeded: () => terminateSpawnChild(state),
  })
  state.timer = setTimeout(() => {
    state.timedOut = true
    terminateSpawnChild(state)
  }, request.timeoutMs)
  child.stdout?.on('data', (chunk: Buffer) => onStreamStdout(state, chunk))
  child.stderr?.on('data', (chunk: Buffer) => onStreamStderr(state, chunk))
  child.once('error', (error) => {
    state.spawnError = error
    if (child.pid === undefined) void finishStream(state, null, null)
  })
  child.once('spawn', () => {
    if (!context.session.closed) {
      sendFrame(context.session.socket, { type: 'started', requestId: request.requestId })
    }
    state.guard?.start()
  })
  child.once('close', (code, signal) => {
    void finishStream(state, code, signal)
  })
}

async function sendStreamOutcome(
  state: StreamState,
  code: number | null,
  signal: NodeJS.Signals | null,
  guardError: RenderError | undefined,
): Promise<void> {
  if (state.settled) return
  state.settled = true
  if (state.context.session.closed) return
  const failure = streamFailure(state.request, state, guardError)
  if (failure !== undefined) {
    sendError(state.context.session.socket, state.request.requestId, failure)
  } else {
    sendFrame(state.context.session.socket, {
      type: 'exit',
      requestId: state.request.requestId,
      code,
      signal,
    })
  }
  sendFrame(state.context.session.socket, { type: 'closed', requestId: state.request.requestId })
  await state.context.finishSession(state.context.session)
}

async function finishStream(
  state: StreamState,
  code: number | null,
  signal: NodeJS.Signals | null,
): Promise<void> {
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
  await sendStreamOutcome(state, code, signal, guardError)
  state.doneResolve()
}

function writeStreamStdin(state: StreamState, data: Buffer): void {
  if (state.settled || state.cancelled) return
  try {
    state.child.stdin?.write(data)
  } catch {
    state.cancelled = true
    terminateSpawnChild(state)
  }
}

function closeStreamStdin(state: StreamState): void {
  if (state.settled) return
  try {
    state.child.stdin?.end()
  } catch {
    /* stdin 已关闭 */
  }
}

async function failStreamSpawn(
  context: OperationContext,
  request: StreamRequest,
  reservationId: string,
  error: unknown,
): Promise<void> {
  await releaseWorkerReservation(context.config.workRoot, reservationId).catch(() => undefined)
  if (!context.session.closed) {
    sendError(context.session.socket, request.requestId, error)
    sendFrame(context.session.socket, { type: 'closed', requestId: request.requestId })
    await context.finishSession(context.session)
  }
}

export function startStreamOperation(
  context: OperationContext,
  request: StreamRequest,
  reservationId: string,
): ActiveOperation {
  let child: StreamState['child']
  try {
    child = spawnDocker(context.config, request, context.ownerScope)
  } catch (error) {
    void failStreamSpawn(context, request, reservationId, error)
    return noopOperation(request.requestId)
  }
  const state = createStreamState(context, request, reservationId, child)
  registerActiveSandboxContainer(context.ownerScope, request.containerName, request.jobId)
  attachStreamProcess(state)
  return {
    requestId: request.requestId,
    writeStdin(data) {
      writeStreamStdin(state, data)
    },
    closeStdin() {
      closeStreamStdin(state)
    },
    cancel() {
      if (state.settled || state.finishing) return
      state.cancelled = true
      terminateSpawnChild(state)
    },
    done: state.done,
  }
}
