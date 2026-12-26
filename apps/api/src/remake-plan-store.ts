import { isUniqueViolation } from './delivery-failures.ts'
import type { RemakePlanStore, AnalysisPatch, RunCompletionPatch } from './remake-plan/store-types.ts'
export type { RemakePlanStore } from './remake-plan/store-types.ts'
import { busy, conflict } from './remake-plan/acceptance.ts'
import {
  businessDbNull,
  connectGeneratedClient,
  type BusinessModels,
  type ConnectedBusinessClient,
} from '@optisensus/database'
import {
  planRowData,
  planScopeWhere,
  planVersionRowData,
  runRowData,
  toPlanRecord,
  toPlanVersionRecord,
  toRunRecord,
} from './remake-plan/records.ts'
import type {
  Acceptance,
  PendingAnalysis,
  RemakePlanAnalysisStatus,
  RemakePlanRecord,
  RemakePlanScope,
  RemakePlanVersionRecord,
  RemakeRunRecord,
  RemakeRunStatus,
} from './remake-plan/types.ts'

type Row = Record<string, unknown>

function analysisColumns(patch: AnalysisPatch, dbNull: object, now: Date): Row {
  return {
    analysisStatus: patch.analysisStatus,
    ...(patch.activeAnalysisId === undefined ? {} : { activeAnalysisId: patch.activeAnalysisId }),
    ...(patch.analysis === undefined
      ? {}
      : { analysisJson: patch.analysis === null ? dbNull : patch.analysis }),
    ...(patch.analysisError === undefined
      ? {}
      : { analysisErrorJson: patch.analysisError === null ? dbNull : patch.analysisError }),
    ...(patch.bumpGeneration ? { analysisGeneration: { increment: 1 } } : {}),
    updatedAt: now,
  }
}

async function appendVersionTx(
  tx: BusinessModels,
  input: Parameters<RemakePlanStore['appendVersion']>[0],
  dbNull: object,
): Promise<RemakePlanRecord | null> {
  const now = new Date(input.version.createdAt)
  const extra: Row =
    input.analysisStatus === undefined
      ? {}
      : analysisColumns(
          {
            analysisStatus: input.analysisStatus,
            ...(input.analysis === undefined ? {} : { analysis: input.analysis }),
            ...(input.activeAnalysisId === undefined ? {} : { activeAnalysisId: input.activeAnalysisId }),
            ...(input.analysisError === undefined ? {} : { analysisError: input.analysisError }),
            ...(input.bumpGeneration ? { bumpGeneration: true } : {}),
          },
          dbNull,
          now,
        )
  const updated = await tx.remakePlan.updateMany({
    where: {
      ...planScopeWhere(input.scope),
      id: input.planId,
      latestVersion: input.expectedVersion,
      analysisStatus: { not: 'pending' },
    },
    data: { latestVersion: input.version.version, name: input.name, updatedAt: now, ...extra },
  })
  if (updated.count === 0) return null
  await tx.remakePlanVersion.create({ data: planVersionRowData(input.version) })
  const row = await tx.remakePlan.findFirst({ where: { ...planScopeWhere(input.scope), id: input.planId } })
  return row ? toPlanRecord(row) : null
}

function optionalColumns(patch: RunCompletionPatch, dbNull: object): Row {
  const out: Row = {}
  if (patch.fileName !== undefined) out.fileName = patch.fileName
  if (patch.contentType !== undefined) out.contentType = patch.contentType
  if (patch.manifest !== undefined) out.manifestJson = patch.manifest
  if (patch.review !== undefined) out.reviewJson = patch.review === null ? dbNull : patch.review
  return out
}

function completionColumns(patch: RunCompletionPatch, dbNull: object, now: Date): Row {
  if (patch.status === 'succeeded') {
    return {
      status: 'succeeded',
      outputVersionId: patch.outputVersionId ?? null,
      outputSha256: patch.outputSha256 ?? null,
      outputBytes: typeof patch.outputBytes === 'number' ? BigInt(patch.outputBytes) : null,
      errorCode: null,
      errorMessage: null,
      completedAt: now,
      updatedAt: now,
      ...optionalColumns(patch, dbNull),
    }
  }
  return {
    status: 'failed',
    outputVersionId: null,
    outputSha256: null,
    outputBytes: null,
    errorCode: patch.errorCode ?? null,
    errorMessage: patch.errorMessage ?? null,
    completedAt: now,
    updatedAt: now,
    ...optionalColumns(patch, dbNull),
  }
}

function fence(plan: RemakePlanRecord, token: string) {
  return {
    ...planScopeWhere(plan.scope),
    id: plan.id,
    latestVersion: plan.latestVersion,
    analysisGeneration: plan.analysisGeneration,
    analysisStatus: 'pending',
    analysisJson: { path: ['acceptance', 'token'], equals: token },
  }
}

async function reserve(
  client: ConnectedBusinessClient,
  dbNull: object,
  plan: RemakePlanRecord,
  acceptance: Acceptance,
  fresh: boolean,
) {
  const analysisJson: PendingAnalysis = { acceptance, previous: plan.analysis }
  if (fresh) {
    try {
      await client.remakePlan.create({ data: { ...planRowData(plan, dbNull), analysisJson } })
    } catch (error) {
      if (!isUniqueViolation(error)) throw error
      const existing = await client.remakePlan.findFirst({
        where: { ...planScopeWhere(plan.scope), requestKey: plan.requestKey },
      })
      if (existing && existing.requestHash !== plan.requestHash) conflict()
      busy()
    }
    return
  }
  const where = plan.acceptance
    ? {
        ...fence(plan, plan.acceptance.token),
        analysisJson: { equals: { acceptance: plan.acceptance, previous: plan.analysis } },
      }
    : {
        ...planScopeWhere(plan.scope),
        id: plan.id,
        latestVersion: plan.latestVersion,
        analysisGeneration: plan.analysisGeneration,
        analysisStatus: plan.analysisStatus,
      }
  const saved = await client.remakePlan.updateMany({
    where,
    data: { analysisJson, analysisStatus: 'pending' },
  })
  if (!saved.count) busy()
}

function acceptanceStore(client: ConnectedBusinessClient, dbNull: object) {
  return {
    reserve: (plan: RemakePlanRecord, state: Acceptance, fresh: boolean) =>
      reserve(client, dbNull, plan, state, fresh),
    discard: async (plan: RemakePlanRecord, state: Acceptance) => {
      const where = fence(plan, state.token)
      if (state.initial) await client.remakePlan.deleteMany({ where })
      else
        await client.remakePlan.updateMany({
          where,
          data: { analysisJson: plan.analysis ?? dbNull, analysisStatus: state.previousStatus },
        })
    },
    checkpoint: async (plan: RemakePlanRecord, acceptance: Acceptance) => {
      const saved = await client.remakePlan.updateMany({
        where: fence(plan, acceptance.token),
        data: {
          analysisJson: { acceptance, previous: plan.analysis },
        },
      })
      if (!saved.count) busy()
    },
    finish: async (
      plan: RemakePlanRecord,
      token: string,
      version: RemakePlanVersionRecord,
      result: RemakePlanRecord,
    ) => {
      await client.$transaction(async (tx) => {
        const saved = await tx.remakePlan.updateMany({
          where: fence(plan, token),
          data: {
            latestVersion: version.version,
            updatedAt: new Date(version.createdAt),
            analysisJson: result.analysis ?? dbNull,
            analysisStatus: result.analysisStatus,
            analysisGeneration: result.analysisGeneration,
            activeAnalysisId: result.activeAnalysisId,
            analysisErrorJson: result.analysisError ?? dbNull,
          },
        })
        if (!saved.count) busy()
        await tx.remakePlanVersion.create({ data: planVersionRowData(version) })
      })
    },
  }
}

function planReadOps(client: ConnectedBusinessClient) {
  return {
    findPlan: async (scope: RemakePlanScope, planId: string) => {
      const row = await client.remakePlan.findFirst({ where: { ...planScopeWhere(scope), id: planId } })
      return row ? toPlanRecord(row) : null
    },
    findPlanByRequestKey: async (scope: RemakePlanScope, requestKey: string) => {
      const row = await client.remakePlan.findFirst({ where: { ...planScopeWhere(scope), requestKey } })
      return row ? toPlanRecord(row) : null
    },
    listPlans: async (scope: RemakePlanScope, referenceId?: string) => {
      const rows = await client.remakePlan.findMany({
        where: {
          ...planScopeWhere(scope),
          versions: { some: {} },
          ...(referenceId === undefined ? {} : { referenceId }),
        },
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      })
      return rows.map(toPlanRecord)
    },
    listVersions: async (scope: RemakePlanScope, planId: string) => {
      const rows = await client.remakePlanVersion.findMany({
        where: { ...planScopeWhere(scope), planId },
        orderBy: [{ version: 'asc' }],
      })
      return rows.map(toPlanVersionRecord)
    },
    findVersion: async (scope: RemakePlanScope, planId: string, version: number) => {
      const row = await client.remakePlanVersion.findFirst({
        where: { ...planScopeWhere(scope), planId, version },
      })
      return row ? toPlanVersionRecord(row) : null
    },
  }
}

function planWriteOps(client: ConnectedBusinessClient, dbNull: object) {
  return {
    createPlanWithVersion: async (plan: RemakePlanRecord, version: RemakePlanVersionRecord) => {
      await client.$transaction(async (tx) => {
        await tx.remakePlan.create({ data: planRowData(plan, dbNull) })
        await tx.remakePlanVersion.create({ data: planVersionRowData(version) })
      })
    },
    appendVersion: (input: Parameters<RemakePlanStore['appendVersion']>[0]) =>
      client.$transaction((tx) => appendVersionTx(tx, input, dbNull)),
    updateAnalysisGuarded: async (
      scope: RemakePlanScope,
      planId: string,
      expectedGeneration: number,
      patch: AnalysisPatch,
      allowedStatuses?: readonly RemakePlanAnalysisStatus[],
    ) => {
      const where: Row = {
        ...planScopeWhere(scope),
        id: planId,
        analysisGeneration: expectedGeneration,
        ...(allowedStatuses === undefined ? {} : { analysisStatus: { in: [...allowedStatuses] } }),
      }
      const updated = await client.remakePlan.updateMany({
        where,
        data: analysisColumns(patch, dbNull, new Date()),
      })
      if (updated.count === 0) return null
      const row = await client.remakePlan.findFirst({ where: { ...planScopeWhere(scope), id: planId } })
      return row ? toPlanRecord(row) : null
    },
    startNewAnalysis: async (
      scope: RemakePlanScope,
      planId: string,
      patch: Omit<AnalysisPatch, 'bumpGeneration'>,
    ) => {
      const updated = await client.remakePlan.updateMany({
        where: { ...planScopeWhere(scope), id: planId },
        data: analysisColumns({ ...patch, bumpGeneration: true }, dbNull, new Date()),
      })
      if (updated.count === 0) return null
      const row = await client.remakePlan.findFirst({ where: { ...planScopeWhere(scope), id: planId } })
      return row ? toPlanRecord(row) : null
    },
  }
}

function runReadOps(client: ConnectedBusinessClient) {
  return {
    findRun: async (scope: RemakePlanScope, planId: string, runId: string) => {
      const row = await client.remakeRun.findFirst({
        where: { ...planScopeWhere(scope), planId, id: runId },
      })
      return row ? toRunRecord(row) : null
    },
    findRunByRequestKey: async (scope: RemakePlanScope, planId: string, requestKey: string) => {
      const row = await client.remakeRun.findFirst({
        where: { ...planScopeWhere(scope), planId, requestKey },
      })
      return row ? toRunRecord(row) : null
    },
    listRuns: async (scope: RemakePlanScope, planId: string) => {
      const rows = await client.remakeRun.findMany({
        where: { ...planScopeWhere(scope), planId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      })
      return rows.map(toRunRecord)
    },
  }
}

function runWriteOps(client: ConnectedBusinessClient, dbNull: object) {
  return {
    createRun: async (record: RemakeRunRecord) =>
      toRunRecord(await client.remakeRun.create({ data: runRowData(record, dbNull) })),
    transitionRunStatus: async (
      scope: RemakePlanScope,
      runId: string,
      from: readonly RemakeRunStatus[],
      data: Parameters<RemakePlanStore['transitionRunStatus']>[3],
    ) => {
      const updated = await client.remakeRun.updateMany({
        where: { ...planScopeWhere(scope), id: runId, status: { in: [...from] } },
        data: { ...data, updatedAt: new Date() },
      })
      if (updated.count === 0) return null
      const row = await client.remakeRun.findFirst({ where: { ...planScopeWhere(scope), id: runId } })
      return row ? toRunRecord(row) : null
    },
    completeRunGuarded: async (
      scope: RemakePlanScope,
      runId: string,
      expectedAttempt: number,
      patch: RunCompletionPatch,
    ) => {
      const updated = await client.remakeRun.updateMany({
        where: {
          ...planScopeWhere(scope),
          id: runId,
          status: 'running',
          attempt: expectedAttempt,
          cancelRequested: false,
        },
        data: completionColumns(patch, dbNull, new Date()),
      })
      if (updated.count === 0) return null
      const row = await client.remakeRun.findFirst({ where: { ...planScopeWhere(scope), id: runId } })
      return row ? toRunRecord(row) : null
    },
    markInFlightInterrupted: async (now: Date) => {
      const updated = await client.remakeRun.updateMany({
        where: { status: { in: ['queued', 'running'] }, cancelRequested: false },
        data: {
          status: 'interrupted',
          errorCode: 'REMAKE_PLAN_INTERRUPTED',
          errorMessage: '服务重启中断了进行中的复刻任务，可发起中断恢复',
          updatedAt: now,
        },
      })
      return updated.count
    },
  }
}

export async function connectRemakePlanStore(canvasUrl: string): Promise<RemakePlanStore> {
  const client = await connectGeneratedClient('business', canvasUrl)
  const dbNull = await businessDbNull()
  return {
    ...acceptanceStore(client, dbNull),
    ...planReadOps(client),
    ...planWriteOps(client, dbNull),
    ...runReadOps(client),
    ...runWriteOps(client, dbNull),
    disconnect: () => client.$disconnect(),
  }
}
