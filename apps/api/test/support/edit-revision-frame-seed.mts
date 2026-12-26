import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { frameBody, frameMapping, frameSourceV1 } from './frame-jobs-http.mts'

const root = resolve(fileURLToPath(new URL('../../../..', import.meta.url)))

type TaskTxLike = {
  updateTask: (taskId: string, data: Record<string, unknown>, now: Date) => Promise<unknown>
}

type TaskStoreLike = {
  createOrGet: (input: Record<string, unknown>) => Promise<unknown>
  transaction: <T>(fn: (tx: TaskTxLike) => Promise<T>) => Promise<T>
  disconnect: () => Promise<void>
}

type TaskStoreModule = {
  connectTaskDatabase: (assetsUrl: string) => Promise<TaskStoreLike>
}

type FramePolicyModule = {
  parseFrameJobInput: (body: unknown) => { intentKey: string; request: Record<string, unknown> }
  frameIntentDigest: (request: Record<string, unknown>) => string
}

async function loadBuiltTaskHelpers(): Promise<{
  connectTaskDatabase: TaskStoreModule['connectTaskDatabase']
  parseFrameJobInput: FramePolicyModule['parseFrameJobInput']
  frameIntentDigest: FramePolicyModule['frameIntentDigest']
}> {
  const storeMod = (await import(
    pathToFileURL(resolve(root, 'apps/api/dist/task-store.js')).href
  )) as TaskStoreModule
  const policyMod = (await import(
    pathToFileURL(resolve(root, 'apps/api/dist/frame-job-policy.js')).href
  )) as FramePolicyModule
  return {
    connectTaskDatabase: storeMod.connectTaskDatabase,
    parseFrameJobInput: policyMod.parseFrameJobInput,
    frameIntentDigest: policyMod.frameIntentDigest,
  }
}

export type SeedFrameJobInput = {
  workspaceId: string
  ownerNamespace: string
  projectId: string
  userId: string
  assetId: string
  versionId: string
  fileName: string
  marker: string
  mappingVersion: string
  intentPrefix: string
}

function buildSeedOutput(fileName: string, objectVersion: string): Record<string, unknown> {
  return {
    fileName,
    objectVersion,
    byteSize: 2048,
    sha256: 'b'.repeat(64),
    image: { width: 1280, height: 720, byteSize: 2048, sha256: 'b'.repeat(64) },
    verification: { verified: true },
    registration: { registered: true },
  }
}

function buildSeedRequest(input: SeedFrameJobInput): Record<string, unknown> {
  return frameBody(`${input.intentPrefix}-${randomUUID()}`, {
    source: frameSourceV1({
      assetId: input.assetId,
      versionId: input.versionId,
      fileName: input.fileName,
      marker: input.marker,
    }),
    selection: {
      strategy: 'timestamp',
      point: { pts: 12498, timeBaseNumerator: 1, timeBaseDenominator: 300000 },
    },
    mapping: frameMapping({
      version: input.mappingVersion,
      timeBaseNumerator: 1,
      timeBaseDenominator: 300000,
      frameIndex: 0,
      frameStartPts: 0,
      frameEndPts: 150000,
    }),
  })
}

export async function seedCompletedFrameJob(assetsUrl: string, input: SeedFrameJobInput): Promise<string> {
  const previousMode = process.env.OPTISENSUS_BUDGET_UNCONFIGURED_MODE
  process.env.OPTISENSUS_BUDGET_UNCONFIGURED_MODE = 'allow'
  try {
    const { connectTaskDatabase, parseFrameJobInput, frameIntentDigest } = await loadBuiltTaskHelpers()
    const store = await connectTaskDatabase(assetsUrl)
    try {
      const now = new Date()
      const parsed = parseFrameJobInput(buildSeedRequest(input))
      const taskId = `tsk_seed_${randomUUID()}`
      await store.createOrGet({
        taskId,
        scope: {
          workspaceId: input.workspaceId,
          ownerNamespace: input.ownerNamespace,
          projectId: input.projectId,
          workbench: 'cy',
        },
        userId: input.userId,
        intentKey: parsed.intentKey,
        request: parsed.request,
        digest: frameIntentDigest(parsed.request),
        traceId: `trace-${input.intentPrefix}`,
        now,
      })
      await store.transaction((tx) =>
        tx.updateTask(
          taskId,
          {
            status: 'succeeded',
            progress: 100,
            executionId: `exe_${randomUUID()}`,
            executionStatus: 'succeeded',
            outputJson: buildSeedOutput(input.fileName, `out-${input.intentPrefix}-1`),
            terminalAt: now,
          },
          now,
        ),
      )
      return taskId
    } finally {
      await store.disconnect()
    }
  } finally {
    if (previousMode === undefined) delete process.env.OPTISENSUS_BUDGET_UNCONFIGURED_MODE
    else process.env.OPTISENSUS_BUDGET_UNCONFIGURED_MODE = previousMode
  }
}
