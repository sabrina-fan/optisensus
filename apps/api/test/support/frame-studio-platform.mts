import assert from 'node:assert/strict'
import { createPrivateKey } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { startAssetsPlatformStub, type AssetsPlatformStub } from './assets-platform-stub.mts'
import { deferred } from './worker-platform-proxy.mts'
import { identityConfig, privatePem, publicKey } from './identity-http-fixtures.mts'
import { appendEvent } from './frame-studio-platform-auth.mts'
import { completeExecution, failRecord } from './frame-studio-platform-execution.mts'
import { dispatch } from './frame-studio-platform-http.mts'
import { sendProblem } from './frame-studio-platform-http-utils.mts'
import type {
  ExecutionRecord,
  FrameStudioPlatform,
  PlatformConfig,
  PlatformState,
  UploadSourceInfo,
} from './frame-studio-platform-state.mts'

export type { ExecutionRecord, FrameStudioPlatform } from './frame-studio-platform-state.mts'

type PlatformOptions = {
  readonly partSizeBytes?: number
  readonly readGrantTtlSeconds?: number
  readonly resolveUploadSource?: (info: UploadSourceInfo) => string | undefined
  readonly outputViaWriteGrant?: boolean
}

function platformStateOf(
  options: PlatformOptions,
  assets: AssetsPlatformStub,
  config: PlatformConfig,
): PlatformState {
  return {
    config,
    assetsUrl: assets.url,
    assets,
    sources: new Map(),
    executions: new Map(),
    byKey: new Map(),
    uploads: [],
    probeMutation: undefined,
    probeDelayMs: 0,
    resolveUploadSource: options.resolveUploadSource,
    outputMutation: 'none',
    outputViaWriteGrant: options.outputViaWriteGrant === true,
    executionFaults: [],
    executionDelayMs: 0,
    executionGates: new Map(),
    cancelHold: false,
    submitDrops: [],
    submittedKeys: [],
    lookupKeys: [],
    eventSeq: 0,
    workerKey: createPrivateKey(privatePem),
  }
}

function platformServerOf(state: PlatformState): Server {
  return createServer((request, response) => {
    void dispatch(state, request, response).catch(() => {
      if (!response.writableEnded) sendProblem(response, 500, 'INTERNAL_ERROR', true)
    })
  })
}

async function listenServer(server: Server): Promise<URL> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  assert.ok(address && typeof address === 'object')
  return new URL(`http://127.0.0.1:${address.port}`)
}

function finishCancellation(state: PlatformState, executionId: string): boolean {
  const execution = state.executions.get(executionId)
  if (execution === undefined) return false
  if (execution.status === 'succeeded' || execution.status === 'failed' || execution.status === 'cancelled') {
    return false
  }
  execution.status = 'cancelled'
  execution.cancelRequested = true
  execution.usageState = 'released'
  appendEvent(execution, 'cancelled', { attemptId: null })
  return true
}

function updateExecution(
  state: PlatformState,
  executionId: string,
  update: (execution: ExecutionRecord) => void,
): void {
  const execution = state.executions.get(executionId)
  if (execution !== undefined) update(execution)
}

function probeControls(
  state: PlatformState,
): Pick<FrameStudioPlatform, 'setProbeMutation' | 'setProbeDelay'> {
  return {
    setProbeMutation(value) {
      state.probeMutation = value
    },
    setProbeDelay(ms) {
      state.probeDelayMs = ms
    },
  }
}

function submitControls(
  state: PlatformState,
): Pick<FrameStudioPlatform, 'dropNextSubmit' | 'holdNextSubmit' | 'submittedKeys' | 'lookupKeys'> {
  return {
    submittedKeys: state.submittedKeys,
    lookupKeys: state.lookupKeys,
    dropNextSubmit() {
      state.submitDrops.push('before-persist')
    },
    holdNextSubmit(hold, disconnect = false) {
      state.submitDrops.push({ hold, disconnect })
    },
  }
}

function executionControls(
  state: PlatformState,
): Pick<FrameStudioPlatform, 'queueExecutionFault' | 'holdExecution' | 'setExecutionDelay'> {
  return {
    queueExecutionFault(fault) {
      state.executionFaults.push(fault)
    },
    holdExecution(intentKey) {
      assert.ok(!state.executionGates.has(intentKey))
      const gate = deferred()
      state.executionGates.set(intentKey, gate.promise)
      return () => {
        state.executionGates.delete(intentKey)
        gate.resolve()
      }
    },
    setExecutionDelay(ms) {
      state.executionDelayMs = ms
    },
  }
}

function createPlatformApi(
  state: PlatformState,
  url: string,
  server: Server,
  assets: AssetsPlatformStub,
): FrameStudioPlatform {
  return {
    url,
    assetsUrl: assets.url,
    assets,
    executions: state.executions,
    ...submitControls(state),
    uploads: state.uploads,
    registerSource(versionId, path) {
      state.sources.set(versionId, { path })
    },
    clearSource(versionId) {
      state.sources.delete(versionId)
    },
    ...probeControls(state),
    setOutputMutation(value) {
      state.outputMutation = value
    },
    setOutputViaWriteGrant(value) {
      state.outputViaWriteGrant = value
    },
    ...executionControls(state),
    setCancelHold(value) {
      state.cancelHold = value
    },
    finishCancellation(executionId) {
      return finishCancellation(state, executionId)
    },
    appendEvent(executionId, type, payload) {
      updateExecution(state, executionId, (execution) => appendEvent(execution, type, payload))
    },
    completeWithOutput(executionId, output) {
      updateExecution(state, executionId, (execution) => void completeExecution(state, execution, output))
    },
    failExecution(executionId, code, retryable = false) {
      updateExecution(state, executionId, (execution) => failRecord(state, execution, code, retryable))
    },
    async close() {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
      await assets.close()
    },
  }
}

export async function startFrameStudioPlatform(options: PlatformOptions = {}): Promise<FrameStudioPlatform> {
  const config: PlatformConfig = { ...identityConfig, environment: 'test', publicKey }
  const assets = await startAssetsPlatformStub({
    ...identityConfig,
    environment: 'test',
    publicKey,
    partSizeBytes: options.partSizeBytes ?? 32_768,
    readGrantTtlSeconds: options.readGrantTtlSeconds ?? 30,
  })
  const state = platformStateOf(options, assets, config)
  const server = platformServerOf(state)
  const base = await listenServer(server)
  return createPlatformApi(state, base.origin, server, assets)
}
